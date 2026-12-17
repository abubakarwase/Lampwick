import type { Highlight, HighlightColor } from "./api";

export const COLORS: readonly HighlightColor[] = [
  "yellow",
  "blue",
  "green",
  "pink",
] as const;

export const SWATCH: Record<HighlightColor, string> = {
  yellow: "#F2C94C",
  blue: "#5B9BF0",
  green: "#5CC48A",
  pink: "#EE7FB5",
};

export interface QuoteMatch {
  start: number;
  end: number;
}

export interface SnippetPart {
  text: string;
  hit: boolean;
}

export function collapseWs(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function findQuote(
  full: string,
  quote: string,
  near: number,
): QuoteMatch | null {
  if (!quote.trim()) return null;

  let best: QuoteMatch | null = null;
  let bestDist = Infinity;
  let pos = 0;
  while (pos <= full.length) {
    const idx = full.indexOf(quote, pos);
    if (idx === -1) break;
    const dist = Math.abs(idx - near);
    if (dist < bestDist) {
      bestDist = dist;
      best = { start: idx, end: idx + quote.length };
    }
    pos = idx + 1;
  }
  if (best) return best;

  const collapsed = collapseWs(quote);
  if (!collapsed) return null;

  const words = collapsed.split(" ").map(escapeRegExp);
  const re = new RegExp(words.join("\\s+"), "g");
  let match: RegExpExecArray | null;
  while ((match = re.exec(full)) !== null) {
    const idx = match.index;
    const dist = Math.abs(idx - near);
    if (dist < bestDist) {
      bestDist = dist;
      best = { start: idx, end: idx + match[0].length };
    }
    if (match[0].length === 0) {
      re.lastIndex += 1;
    }
  }
  return best;
}

export function splitSnippet(s: string): SnippetPart[] {
  const parts: SnippetPart[] = [];
  let hit = false;
  let buf = "";
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === "\u0002") {
      if (buf) parts.push({ text: buf, hit });
      buf = "";
      hit = true;
    } else if (ch === "\u0003") {
      if (buf) parts.push({ text: buf, hit });
      buf = "";
      hit = false;
    } else {
      buf += ch;
    }
  }
  if (buf) parts.push({ text: buf, hit });
  return parts;
}

export function citation(
  text: string,
  bookTitle: string,
  author: string | null,
  chapterTitle: string | null,
): string {
  let source = bookTitle;
  const cleanAuthor = author?.trim();
  if (cleanAuthor) {
    source += `, ${cleanAuthor}`;
  }
  const cleanChapter = chapterTitle?.trim();
  if (cleanChapter) {
    source += `. ${cleanChapter}`;
  }
  return `\u201c${text}\u201d\n\u2014 ${source}`;
}

export function sortHighlights<
  T extends Pick<Highlight, "chapterIdx" | "startBlock" | "startOffset" | "id">,
>(list: readonly T[]): T[] {
  return [...list].sort(
    (a, b) =>
      a.chapterIdx - b.chapterIdx ||
      a.startBlock - b.startBlock ||
      a.startOffset - b.startOffset ||
      a.id - b.id,
  );
}

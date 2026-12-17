import type { Highlight as HighlightRecord, HighlightColor } from "@/lib/api";
import { COLORS, collapseWs, findQuote } from "@/lib/highlights";

export interface BlockPoint {
  block: number;
  offset: number;
}

export interface HighlightAnchor {
  startBlock: number;
  startOffset: number;
  endBlock: number;
  endOffset: number;
}

export interface ReanchorPayload extends HighlightAnchor {
  chapterIdx: number;
}

export interface SelectionAnchor extends HighlightAnchor {
  text: string;
  range: Range;
}

export interface PaintedHighlightEntry {
  id: number;
  color: HighlightColor;
  hasNote: boolean;
  range: Range;
}

export interface ResolvedHighlight {
  range: Range;
  moved?: HighlightAnchor;
}

const HL_NAMES = [
  "hl-yellow",
  "hl-blue",
  "hl-green",
  "hl-pink",
  "hl-note",
] as const;

const SEARCH_HIGHLIGHT_CAP = 2000;

function isInsideCopyButton(node: Node): boolean {
  const el =
    node.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : node.parentElement;
  return Boolean(el && el.closest("button.rd-copy"));
}

export function textNodes(root: Node): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (isInsideCopyButton(node)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let cur: Node | null;
  while ((cur = walker.nextNode()) !== null) {
    nodes.push(cur as Text);
  }
  return nodes;
}

function normalizeToTextPosition(
  container: HTMLElement,
  node: Node,
  offset: number,
): { node: Text; offset: number } | null {
  if (!container.contains(node)) return null;

  if (node.nodeType === Node.TEXT_NODE) {
    if (isInsideCopyButton(node)) return null;
    const textNode = node as Text;
    const clamped = Math.max(0, Math.min(offset, textNode.data.length));
    return { node: textNode, offset: clamped };
  }

  const childCount = node.childNodes.length;
  const clampedOffset = Math.max(0, Math.min(offset, childCount));

  for (let i = clampedOffset; i < childCount; i += 1) {
    const child = node.childNodes[i];
    if (isInsideCopyButton(child)) continue;
    if (child.nodeType === Node.TEXT_NODE) {
      return { node: child as Text, offset: 0 };
    }
    const tns = textNodes(child);
    if (tns.length > 0) {
      return { node: tns[0], offset: 0 };
    }
  }

  for (let i = clampedOffset - 1; i >= 0; i -= 1) {
    const child = node.childNodes[i];
    if (isInsideCopyButton(child)) continue;
    if (child.nodeType === Node.TEXT_NODE) {
      const tn = child as Text;
      return { node: tn, offset: tn.data.length };
    }
    const tns = textNodes(child);
    if (tns.length > 0) {
      const last = tns[tns.length - 1];
      return { node: last, offset: last.data.length };
    }
  }

  return null;
}

export function boundaryToPoint(
  container: HTMLElement,
  node: Node,
  offset: number,
): BlockPoint | null {
  const pos = normalizeToTextPosition(container, node, offset);
  if (!pos) return null;

  const blockEl = pos.node.parentElement?.closest<HTMLElement>("[data-b]") ?? null;
  if (!blockEl || !container.contains(blockEl)) return null;

  const rawBlock = blockEl.getAttribute("data-b");
  const block = rawBlock == null ? NaN : Number(rawBlock);
  if (!Number.isFinite(block)) return null;

  const tns = textNodes(blockEl);
  let total = 0;
  for (let i = 0; i < tns.length; i += 1) {
    const tn = tns[i];
    if (tn === pos.node) {
      return { block, offset: total + pos.offset };
    }
    total += tn.data.length;
  }

  return null;
}

export function pointToBoundary(
  container: HTMLElement,
  block: number,
  offset: number,
  side: "start" | "end",
): { node: Text; offset: number } | null {
  if (offset < 0) return null;
  const blockEl = container.querySelector<HTMLElement>(`[data-b="${block}"]`);
  if (!blockEl) return null;

  const tns = textNodes(blockEl);
  if (tns.length === 0) return null;

  let acc = 0;
  for (let i = 0; i < tns.length; i += 1) {
    const tn = tns[i];
    const len = tn.data.length;
    if (side === "start") {
      if (offset < acc + len || (offset === acc + len && i === tns.length - 1)) {
        return { node: tn, offset: offset - acc };
      }
    } else if (offset <= acc + len) {
      return { node: tn, offset: offset - acc };
    }
    acc += len;
  }

  return null;
}

export function rangeText(range: Range, container: HTMLElement): string {
  if (range.collapsed) return "";

  const ancestor = range.commonAncestorContainer;
  if (ancestor.nodeType === Node.TEXT_NODE) {
    if (isInsideCopyButton(ancestor)) return "";
    return (ancestor as Text).data.slice(range.startOffset, range.endOffset);
  }

  const root = container.contains(ancestor) ? ancestor : container;
  const tns = textNodes(root);
  let out = "";
  for (let i = 0; i < tns.length; i += 1) {
    const tn = tns[i];
    if (range.comparePoint(tn, tn.data.length) < 0) continue;
    if (range.comparePoint(tn, 0) > 0) break;
    const start = tn === range.startContainer ? range.startOffset : 0;
    const end = tn === range.endContainer ? range.endOffset : tn.data.length;
    if (end > start) {
      out += tn.data.slice(start, end);
    }
  }
  return out;
}

export function selectionAnchor(
  container: HTMLElement,
): SelectionAnchor | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;

  const range = sel.getRangeAt(0);
  if (range.collapsed) return null;

  const chapterEl = container.querySelector<HTMLElement>(".rd-chapter");
  if (!chapterEl) return null;
  if (
    !chapterEl.contains(range.startContainer) ||
    !chapterEl.contains(range.endContainer)
  ) {
    return null;
  }

  const start = boundaryToPoint(
    chapterEl,
    range.startContainer,
    range.startOffset,
  );
  const end = boundaryToPoint(chapterEl, range.endContainer, range.endOffset);
  if (!start || !end) return null;
  if (
    end.block < start.block ||
    (end.block === start.block && end.offset <= start.offset)
  ) {
    return null;
  }

  const text = rangeText(range, chapterEl);
  if (!text.trim()) return null;

  return {
    startBlock: start.block,
    startOffset: start.offset,
    endBlock: end.block,
    endOffset: end.offset,
    text,
    range: range.cloneRange(),
  };
}

interface TextSpan {
  node: Text;
  start: number;
  end: number;
}

function globalOffsetToBoundary(
  spans: readonly TextSpan[],
  offset: number,
  side: "start" | "end",
): { node: Text; offset: number } | null {
  for (let i = 0; i < spans.length; i += 1) {
    const span = spans[i];
    if (side === "start") {
      if (
        offset < span.end ||
        (offset === span.end && i === spans.length - 1)
      ) {
        return { node: span.node, offset: Math.max(0, offset - span.start) };
      }
    } else if (offset <= span.end) {
      return { node: span.node, offset: Math.max(0, offset - span.start) };
    }
  }
  return null;
}

export function resolveHighlight(
  container: HTMLElement,
  h: HighlightRecord,
): ResolvedHighlight | null {
  const expectedText = collapseWs(h.text);
  if (!expectedText) return null;

  const start = pointToBoundary(container, h.startBlock, h.startOffset, "start");
  const end = pointToBoundary(container, h.endBlock, h.endOffset, "end");
  if (start && end) {
    try {
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      if (!range.collapsed && collapseWs(rangeText(range, container)) === expectedText) {
        return { range };
      }
    } catch {
    }
  }

  const tns = textNodes(container);
  if (tns.length === 0) return null;

  const spans: TextSpan[] = [];
  let full = "";
  const oldBlockEl = container.querySelector<HTMLElement>(
    `[data-b="${h.startBlock}"]`,
  );
  let near = 0;
  let foundNear = false;

  for (let i = 0; i < tns.length; i += 1) {
    const tn = tns[i];
    const startIdx = full.length;
    if (!foundNear && oldBlockEl && oldBlockEl.contains(tn)) {
      near = startIdx + Math.max(0, h.startOffset);
      foundNear = true;
    }
    full += tn.data;
    spans.push({ node: tn, start: startIdx, end: full.length });
  }

  const match = findQuote(full, h.text, near);
  if (!match) return null;

  const repairedStart = globalOffsetToBoundary(spans, match.start, "start");
  const repairedEnd = globalOffsetToBoundary(spans, match.end, "end");
  if (!repairedStart || !repairedEnd) return null;

  const range = document.createRange();
  range.setStart(repairedStart.node, repairedStart.offset);
  range.setEnd(repairedEnd.node, repairedEnd.offset);
  if (range.collapsed) return null;

  const startPt = boundaryToPoint(
    container,
    repairedStart.node,
    repairedStart.offset,
  );
  const endPt = boundaryToPoint(
    container,
    repairedEnd.node,
    repairedEnd.offset,
  );
  if (!startPt || !endPt) {
    return { range };
  }

  return {
    range,
    moved: {
      startBlock: startPt.block,
      startOffset: startPt.offset,
      endBlock: endPt.block,
      endOffset: endPt.offset,
    },
  };
}

export function paintHighlights(entries: readonly PaintedHighlightEntry[]): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS) || !CSS.highlights) {
    return;
  }

  const byColor: Record<HighlightColor, Range[]> = {
    yellow: [],
    blue: [],
    green: [],
    pink: [],
  };
  const noteRanges: Range[] = [];

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    byColor[entry.color].push(entry.range);
    if (entry.hasNote) {
      noteRanges.push(entry.range);
    }
  }

  for (let i = 0; i < COLORS.length; i += 1) {
    const color = COLORS[i];
    const ranges = byColor[color];
    const name = `hl-${color}`;
    if (ranges.length > 0) {
      CSS.highlights.set(name, new Highlight(...ranges));
    } else {
      CSS.highlights.delete(name);
    }
  }

  if (noteRanges.length > 0) {
    CSS.highlights.set("hl-note", new Highlight(...noteRanges));
  } else {
    CSS.highlights.delete("hl-note");
  }
}

export function clearHighlights(): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS) || !CSS.highlights) {
    return;
  }
  for (let i = 0; i < HL_NAMES.length; i += 1) {
    CSS.highlights.delete(HL_NAMES[i]);
  }
}

function queryTokens(input: string): string[] {
  const out: string[] = [];
  const rawTokens = input.trim().split(/\s+/);
  for (let i = 0; i < rawTokens.length; i += 1) {
    const cleaned = rawTokens[i]
      .replace(/[^\p{L}\p{N}'-]/gu, "")
      .replace(/^['-]+|['-]+$/g, "");
    if (cleaned) {
      out.push(cleaned);
    }
  }
  return out;
}

export function paintSearch(
  container: HTMLElement,
  query: string,
  currentBlock: number | null,
): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS) || !CSS.highlights) {
    return;
  }

  const tokens = queryTokens(query);
  if (tokens.length === 0) {
    clearSearch();
    return;
  }

  const escaped = [...tokens].sort((a, b) => b.length - a.length).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(escaped.join("|"), "giu");
  const wordCharRe = /[\p{L}\p{N}]/u;

  const currentBlockEl =
    currentBlock != null
      ? container.querySelector<HTMLElement>(`[data-b="${currentBlock}"]`)
      : null;

  const currentRanges: Range[] = [];
  const otherRanges: Range[] = [];
  const tns = textNodes(container);
  let total = 0;

  for (let i = 0; i < tns.length && total < SEARCH_HIGHLIGHT_CAP; i += 1) {
    const tn = tns[i];
    const data = tn.data;
    if (!data) continue;
    const isCurrent = Boolean(currentBlockEl && currentBlockEl.contains(tn));
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(data)) !== null) {
      const start = m.index;
      if (start > 0 && wordCharRe.test(data[start - 1])) {
        if (m[0].length === 0) re.lastIndex += 1;
        continue;
      }
      const end = start + m[0].length;
      if (end > start) {
        const range = document.createRange();
        range.setStart(tn, start);
        range.setEnd(tn, end);
        if (isCurrent) {
          currentRanges.push(range);
        } else {
          otherRanges.push(range);
        }
        total += 1;
        if (total >= SEARCH_HIGHLIGHT_CAP) break;
      } else {
        re.lastIndex += 1;
      }
    }
  }

  if (otherRanges.length > 0) {
    CSS.highlights.set("rd-search", new Highlight(...otherRanges));
  } else {
    CSS.highlights.delete("rd-search");
  }

  if (currentRanges.length > 0) {
    CSS.highlights.set("rd-search-current", new Highlight(...currentRanges));
  } else {
    CSS.highlights.delete("rd-search-current");
  }
}

export function clearSearch(): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS) || !CSS.highlights) {
    return;
  }
  CSS.highlights.delete("rd-search");
  CSS.highlights.delete("rd-search-current");
}

export function hitTest(
  x: number,
  y: number,
  entries: readonly PaintedHighlightEntry[],
): number | null {
  if (entries.length === 0 || typeof document.caretRangeFromPoint !== "function") {
    return null;
  }
  const caret = document.caretRangeFromPoint(x, y);
  if (!caret) return null;
  const node = caret.startContainer;
  const offset = caret.startOffset;
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    try {
      if (entry.range.isPointInRange(node, offset)) {
        return entry.id;
      }
    } catch {
    }
  }
  return null;
}

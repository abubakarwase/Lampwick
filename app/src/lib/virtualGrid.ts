export const MIN_COL = 160;
export const GAP = 40;

export function columnCount(width: number): number {
  return Math.max(1, Math.floor((width + GAP) / (MIN_COL + GAP)));
}

export function chunkRows<T>(items: T[], cols: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));
  return rows;
}

export function rowOffsets(heights: number[]): number[] {
  const offsets = [0];
  for (let i = 0; i < heights.length; i++) {
    offsets.push(offsets[i] + heights[i] + (i < heights.length - 1 ? GAP : 0));
  }
  return offsets;
}

function upperBound(offsets: number[], value: number): number {
  let lo = 0;
  let hi = offsets.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid] <= value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function visibleRange(
  offsets: number[],
  viewTop: number,
  viewBottom: number,
  overscanPx: number,
): { start: number; end: number } {
  const rows = offsets.length - 1;
  if (rows <= 0) return { start: 0, end: 0 };
  const start = Math.min(rows - 1, Math.max(0, upperBound(offsets, viewTop - overscanPx) - 1));
  const end = Math.min(rows, Math.max(start + 1, upperBound(offsets, viewBottom + overscanPx) - 1 + 1));
  return { start, end };
}

export function estimateRowHeight(width: number, cols: number): number {
  const colWidth = (width - GAP * (cols - 1)) / cols;
  return Math.round(colWidth * 1.5 + 12 + 40 + 12 + 8);
}

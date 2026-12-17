import test from "node:test";
import assert from "node:assert/strict";
import {
  chunkRows,
  columnCount,
  rowOffsets,
  visibleRange,
} from "../src/lib/virtualGrid.ts";

test("column counts", () => {
  const cases: [number, number][] = [
    [159, 1],
    [160, 1],
    [359, 1],
    [360, 2],
    [760, 4],
    [1200, 6],
  ];
  for (const [width, cols] of cases) assert.equal(columnCount(width), cols);
});

test("chunking 95 books at 4 columns", () => {
  const rows = chunkRows(Array.from({ length: 95 }, (_, i) => i), 4);
  assert.equal(rows.length, 24);
  assert.equal(rows[23].length, 3);
});

test("offsets include gaps", () => {
  assert.deepEqual(rowOffsets([100, 100, 100]), [0, 140, 280, 380]);
  assert.deepEqual(rowOffsets([]), [0]);
});

test("visible range is small and clamped", () => {
  const offsets = rowOffsets(Array(24).fill(330));
  const mid = visibleRange(offsets, 4000, 4800, 800);
  assert.ok(mid.end - mid.start <= 8);
  assert.ok(mid.end - mid.start < 24);
  assert.ok(mid.start > 0 && mid.end < 24);
  const top = visibleRange(offsets, -500, 300, 800);
  assert.equal(top.start, 0);
  assert.ok(top.end >= 1);
  const bottom = visibleRange(offsets, 99999, 100800, 800);
  assert.equal(bottom.end, 24);
  assert.equal(bottom.start, 23);
  assert.deepEqual(visibleRange([0], 0, 100, 100), { start: 0, end: 0 });
});

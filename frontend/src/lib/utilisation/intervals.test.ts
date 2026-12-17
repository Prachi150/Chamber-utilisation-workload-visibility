import { describe, expect, it } from "vitest";
import { HOUR_MS, idleGaps } from "./intervals";

const h = (n: number) => n * HOUR_MS;

describe("idleGaps", () => {
  it("is the whole window when nothing is busy", () => {
    expect(idleGaps([], h(0), h(10))).toEqual([{ start: h(0), end: h(10) }]);
  });

  it("returns the gaps between, before and after busy stretches, merging overlaps", () => {
    const busy = [
      { start: h(2), end: h(4) },
      { start: h(3), end: h(5) },
      { start: h(7), end: h(8) },
    ];
    expect(idleGaps(busy, h(0), h(10))).toEqual([
      { start: h(0), end: h(2) },
      { start: h(5), end: h(7) },
      { start: h(8), end: h(10) },
    ]);
  });

  it("clips busy stretches to the window and drops short gaps", () => {
    const busy = [
      { start: h(-5), end: h(1) },
      { start: h(1.5), end: h(20) },
    ];
    expect(idleGaps(busy, h(0), h(10))).toEqual([{ start: h(1), end: h(1.5) }]);
    expect(idleGaps(busy, h(0), h(10), h(1))).toEqual([]);
  });

  it("is empty for an empty window", () => {
    expect(idleGaps([], h(5), h(5))).toEqual([]);
  });
});

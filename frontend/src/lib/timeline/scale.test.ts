import { describe, expect, it } from "vitest";
import { alignToColumns, autoScale, buildAxis, packLanes } from "./scale";

const at = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h).getTime();

describe("time axis", () => {
  it("weekly view: ISO weeks under month headers, clipped to the range", () => {
    const axis = buildAxis({ start: at(2026, 1, 1), end: at(2026, 4, 1) }, "week");
    expect(axis.groups.map((g) => g.label)).toEqual(["January 2026", "February 2026", "March 2026"]);
    expect(axis.columns[0].label).toBe("Week 1");
    expect(axis.columns[0].start).toBe(at(2026, 1, 1)); // partial first week starts at range start
    expect(axis.columns.at(-1)!.end).toBe(at(2026, 4, 1));
  });

  it("daily view: one column per day, weekends flagged", () => {
    const axis = buildAxis({ start: at(2026, 9, 28), end: at(2026, 10, 5) }, "day");
    expect(axis.columns).toHaveLength(7);
    expect(axis.columns.filter((c) => c.muted)).toHaveLength(2);
    expect(axis.groups.map((g) => g.label)).toEqual(["September 2026", "October 2026"]);
  });

  it("daily view zooms to hours for ranges of three days or less", () => {
    const axis = buildAxis({ start: at(2026, 10, 1), end: at(2026, 10, 2) }, "day");
    expect(axis.columns).toHaveLength(24);
    expect(axis.groups).toHaveLength(1);
  });

  it("monthly view: months under years", () => {
    const axis = buildAxis({ start: at(2025, 10, 1), end: at(2026, 10, 1) }, "month");
    expect(axis.columns).toHaveLength(12);
    expect(axis.groups.map((g) => g.label)).toEqual(["2025", "2026"]);
  });

  it("widens ranges to whole columns so edge weeks are never slivers", () => {
    const r = alignToColumns({ start: at(2026, 7, 1), end: at(2026, 10, 1) }, "week");
    expect(r.start).toBe(at(2026, 6, 29)); // Monday of ISO week 27
    expect(r.end).toBe(at(2026, 10, 5)); // end of ISO week 40
    const axis = buildAxis(r, "week");
    for (const c of axis.columns) expect(c.end - c.start).toBe(7 * 86_400_000);
    // Already-aligned ranges are untouched.
    const week = { start: at(2026, 9, 28), end: at(2026, 10, 5) };
    expect(alignToColumns(week, "day")).toEqual(week);
    expect(alignToColumns({ start: at(2026, 9, 1), end: at(2026, 10, 1) }, "month")).toEqual({ start: at(2026, 9, 1), end: at(2026, 10, 1) });
  });

  it("picks a sensible default scale from the range length", () => {
    expect(autoScale({ start: at(2026, 9, 28), end: at(2026, 10, 5) })).toBe("day");
    expect(autoScale({ start: at(2026, 7, 1), end: at(2026, 10, 1) })).toBe("week");
    expect(autoScale({ start: at(2025, 10, 1), end: at(2026, 10, 1) })).toBe("month");
  });
});

describe("lane packing", () => {
  it("keeps sequential bars on one lane and stacks overlaps", () => {
    const lanes = packLanes(
      [
        { id: "a", start: 0, end: 10 },
        { id: "b", start: 10, end: 20 },
        { id: "c", start: 5, end: 15 },
      ],
      0.001,
      0,
      0,
    );
    const byId = Object.fromEntries(lanes.map((l) => [l.item.id, l.lane]));
    expect(byId).toEqual({ a: 0, c: 1, b: 0 });
  });

  it("stacks bars that would touch on screen even if they don't overlap in time", () => {
    // 1 px = 10 ms, bars need 6 px (60 ms) of room.
    const lanes = packLanes(
      [
        { id: "a", start: 0, end: 5 },
        { id: "b", start: 20, end: 25 },
      ],
      10,
    );
    expect(lanes.map((l) => l.lane)).toEqual([0, 1]);
  });
});

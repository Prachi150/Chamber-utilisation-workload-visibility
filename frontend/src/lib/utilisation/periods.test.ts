import { describe, expect, it } from "vitest";
import { bestGranularity, buildPeriod, fits, formatRange, PRESETS, selectionRange, validateRange } from "./periods";

const NOW = new Date(2026, 9, 1, 10, 0).getTime(); // Thu 01 Oct 2026, 10:00
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe("presets", () => {
  it("resolve to the expected calendar ranges", () => {
    const r = (id: (typeof PRESETS)[number]["id"]) => formatRange(selectionRange({ kind: "preset", preset: id }, NOW));
    expect(r("today")).toBe("Thu, 01 Oct 2026");
    expect(r("yesterday")).toBe("Wed, 30 Sep 2026");
    expect(r("currentWeek")).toBe("28 Sep – 04 Oct 2026");
    expect(r("previousWeek")).toBe("21 Sep – 27 Sep 2026");
    expect(r("previous7Days")).toBe("24 Sep – 30 Sep 2026");
    expect(r("currentMonth")).toBe("01 Oct – 31 Oct 2026");
    expect(r("previous3Months")).toBe("01 Jul – 30 Sep 2026");
    expect(r("previousYear")).toBe("01 Jan – 31 Dec 2025");
  });

  it("counts columns exactly", () => {
    const day = { start: at(2026, 10, 1), end: at(2026, 10, 2) };
    expect(fits(day, "month")).toBe(false); // one weekly column is not a useful view
    const p = buildPeriod({ granularity: "month", selection: { kind: "preset", preset: "currentMonth" }, now: NOW });
    expect(p.buckets).toHaveLength(5);
  });

  it("every preset fits its natural granularity", () => {
    for (const p of PRESETS) expect(fits(selectionRange({ kind: "preset", preset: p.id }, NOW), p.granularity), p.id).toBe(true);
  });

  it("compares against the preceding period of the same kind", () => {
    const p = buildPeriod({ granularity: "month", selection: { kind: "preset", preset: "currentMonth" }, now: NOW });
    expect(formatRange(p.previous)).toBe("01 Sep – 30 Sep 2026");
    expect(p.label).toBe("Current Month · 01 Oct – 31 Oct 2026");
  });
});

describe("custom ranges", () => {
  it("support times and align hourly columns to the clock", () => {
    const p = buildPeriod({ granularity: "day", selection: { kind: "custom", start: at(2026, 10, 1, 14, 30), end: at(2026, 10, 1, 17, 0) }, now: NOW });
    expect(p.buckets.map((b) => b.label)).toEqual(["14", "15", "16"]);
    expect(p.label).toBe("01 Oct 2026, 14:30 – 17:00");
  });

  it("pick the finest granularity that keeps the view readable", () => {
    expect(bestGranularity({ start: at(2026, 10, 1), end: at(2026, 10, 2) })).toBe("day");
    expect(bestGranularity({ start: at(2026, 9, 1), end: at(2026, 10, 1) })).toBe("week");
    expect(bestGranularity({ start: at(2026, 1, 1), end: at(2026, 10, 1) })).toBe("month");
    expect(bestGranularity({ start: at(2026, 9, 1), end: at(2026, 10, 1) }, "month")).toBe("month");
  });

  it("reject empty, inverted or over-long ranges", () => {
    expect(validateRange({ start: at(2026, 10, 2), end: at(2026, 10, 1) })).toMatch(/after start/);
    expect(validateRange({ start: at(2026, 10, 1, 10), end: at(2026, 10, 1, 10, 30) })).toMatch(/1 hour/);
    expect(validateRange({ start: at(2024, 1, 1), end: at(2026, 1, 1) })).toMatch(/14 months/);
    expect(validateRange({ start: at(2026, 10, 1), end: at(2026, 10, 8) })).toBeNull();
  });
});

describe("buckets by unit", () => {
  it("cuts a range into calendar months, edges cut to the range", async () => {
    const { buildBucketsBy } = await import("./periods");
    const b = buildBucketsBy({ start: new Date(2026, 6, 15).getTime(), end: new Date(2026, 9, 1).getTime() }, "month");
    expect(b.map((x) => x.longLabel)).toEqual(["July 2026", "August 2026", "September 2026"]);
    expect(b[0].start).toBe(new Date(2026, 6, 15).getTime());
    expect(b[1].start).toBe(new Date(2026, 7, 1).getTime());
  });

  it("follows the timeline's scale: Daily is hours for up to 3 days", async () => {
    const { scaleUnit } = await import("@/lib/timeline/scale");
    const day = 86_400_000;
    expect(scaleUnit({ start: 0, end: 2 * day }, "day")).toBe("hour");
    expect(scaleUnit({ start: 0, end: 30 * day }, "day")).toBe("day");
    expect(scaleUnit({ start: 0, end: 30 * day }, "week")).toBe("week");
    expect(scaleUnit({ start: 0, end: 365 * day }, "month")).toBe("month");
  });

  it("steps up to coarser cells when the scale's would be too many", async () => {
    const { scaleBuckets } = await import("@/lib/timeline/scale");
    const year = { start: new Date(2025, 11, 1).getTime(), end: new Date(2026, 11, 1).getTime() };
    expect(scaleBuckets(year, "day").unit).toBe("week");
    expect(scaleBuckets(year, "month").buckets).toHaveLength(12);
    expect(scaleBuckets({ start: year.start, end: new Date(2026, 0, 1).getTime() }, "day").buckets).toHaveLength(31);
  });
});

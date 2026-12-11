import { describe, expect, it } from "vitest";
import type { TestRun, TestStatus } from "@/types/domain";
import type { ChamberRow, WorkloadFilters } from "./aggregate";
import { kpiFigures, withFocus } from "./kpis";

const H = 3_600_000;
const NOW = new Date(2026, 9, 15, 12, 0).getTime(); // Thu 15 Oct 2026, 12:00 local
const OCTOBER = { start: new Date(2026, 9, 1).getTime(), end: new Date(2026, 10, 1).getTime() };
const SEPTEMBER = { start: new Date(2026, 8, 1).getTime(), end: new Date(2026, 9, 1).getTime() };

let n = 0;
/** A test from `from` to `to` (ms), with the timing fields LG's status implies. */
function test(chamberId: string, status: TestStatus, from: number, to: number): TestRun {
  const started = status === "running" || status === "downtime" || status === "completed";
  return {
    id: `t${++n}`,
    chamberId,
    testName: "Test",
    testType: "MP",
    productCategory: "AC",
    partName: "p",
    partNumber: "n",
    supplier: "s",
    quantity: 1,
    plannedStart: from,
    plannedEnd: to,
    actualStart: started ? from : undefined,
    actualEnd: status === "completed" ? to : undefined,
    expectedEnd: status === "running" || status === "downtime" ? to : undefined,
    status,
  };
}

const row = (id: string, tests: TestRun[]) => ({ chamber: { id }, stats: { hasData: true, tests } }) as unknown as ChamberRow;

describe("KPI figures", () => {
  it("counts chambers running an In Progress or Downtime test now; Running, Idle and Inactive add up to Total", () => {
    const rows = [
      row("A", [test("A", "running", NOW - 24 * H, NOW + 24 * H), test("A", "running", NOW - H, NOW + H)]),
      row("B", [test("B", "downtime", NOW - 24 * H, NOW + 24 * H)]),
      row("C", [test("C", "completed", NOW - 72 * H, NOW - 48 * H), test("C", "planned", NOW + 24 * H, NOW + 48 * H)]),
      row("D", []),
    ];
    const f = kpiFigures(rows, 50, OCTOBER, NOW);
    expect(f.live).toBe(true);
    expect(f.chamberIds).toEqual(["A", "B", "C", "D"]);
    // Chambers, not tests: A runs two tests and counts once.
    expect(f.runningChamberIds).toEqual(["A", "B"]);
    expect(f.idleChamberIds).toEqual(["C"]);
    expect(f.inactiveChamberIds).toEqual(["D"]);
  });

  it("treats a chamber whose only test was cancelled as inactive", () => {
    const f = kpiFigures([row("A", [test("A", "cancelled", NOW - 24 * H, NOW + 24 * H)])], 0, OCTOBER, NOW);
    expect(f.runningChamberIds).toEqual([]);
    expect(f.idleChamberIds).toEqual([]);
    expect(f.inactiveChamberIds).toEqual(["A"]);
  });

  it("describes a past range at its last moment, not as 'nothing running now'", () => {
    const lastDay = SEPTEMBER.end - 24 * H;
    const rows = [
      row("A", [test("A", "completed", lastDay - 48 * H, SEPTEMBER.end + 24 * H)]), // ran over the month end
      row("B", [test("B", "completed", SEPTEMBER.start, SEPTEMBER.start + 48 * H)]), // finished early in the month
    ];
    const f = kpiFigures(rows, 30, SEPTEMBER, NOW);
    expect(f.live).toBe(false);
    expect(f.at).toBe(SEPTEMBER.end - 1);
    expect(f.runningChamberIds).toEqual(["A"]);
    expect(f.idleChamberIds).toEqual(["B"]);
  });

  it("picking a card shows just the chambers it counts", () => {
    const rows = [row("A", [test("A", "running", NOW - H, NOW + H)]), row("B", [test("B", "planned", NOW + H, NOW + 2 * H)]), row("C", [])];
    const f = kpiFigures(rows, 10, OCTOBER, NOW);
    const none: WorkloadFilters = { chamberIds: [], testTypes: [], productCategories: [], testStatuses: [] };
    expect(withFocus(none, "running", f).chamberIds).toEqual(["A"]);
    expect(withFocus(none, "idle", f).chamberIds).toEqual(["B"]);
    expect(withFocus(none, "inactive", f).chamberIds).toEqual(["C"]);
    expect(withFocus(none, null, f)).toBe(none);
  });
});

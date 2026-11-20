import { describe, expect, it } from "vitest";
import type { TestRun, TestStatus } from "@/types/domain";
import type { ChamberStatus } from "@/lib/chamberState";
import type { ChamberRow, WorkloadFilters } from "./aggregate";
import { kpiFigures, liveFocus, withFocus } from "./kpis";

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
const status = (state: ChamberStatus["state"]): ChamberStatus => ({ state, tests: [], at: NOW });

describe("KPI figures", () => {
  it("counts In Progress and Downtime tests as active now, never cancelled ones", () => {
    const rows = [
      row("A", [test("A", "running", NOW - 24 * H, NOW + 24 * H)]),
      row("B", [test("B", "downtime", NOW - 24 * H, NOW + 24 * H), test("B", "cancelled", NOW - H, NOW + H)]),
      row("C", [test("C", "completed", NOW - 72 * H, NOW - 48 * H), test("C", "planned", NOW + 24 * H, NOW + 48 * H)]),
    ];
    const f = kpiFigures(rows, 50, OCTOBER, NOW, {});
    expect(f.live).toBe(true);
    expect(f.activeTestIds).toHaveLength(2);
  });

  it("Idle and Inactive count chambers by their Runtime signal now: switched on with nothing running, and switched off", () => {
    const rows = ["A", "B", "C", "D", "E"].map((id) => row(id, []));
    const f = kpiFigures(rows, 50, OCTOBER, NOW, { A: status("running"), B: status("idle"), C: status("inactive"), D: status("idle") });
    expect(f.machine).toBe("ready");
    expect(f.idleChamberIds).toEqual(["B", "D"]);
    expect(f.inactiveChamberIds).toEqual(["C"]); // E has no signal: neither
  });

  it("while the Runtime signals load, Idle and Inactive wait", () => {
    const f = kpiFigures([row("A", [])], 50, OCTOBER, NOW, undefined);
    expect(f.machine).toBe("loading");
    expect(f.idleChamberIds).toEqual([]);
  });

  it("describes a past range's active tests at its last moment; Idle and Inactive are not given", () => {
    const lastDay = SEPTEMBER.end - 24 * H;
    const rows = [
      row("A", [test("A", "completed", lastDay - 48 * H, SEPTEMBER.end + 24 * H)]), // ran over the month end
      row("B", [test("B", "completed", SEPTEMBER.start, SEPTEMBER.start + 48 * H)]), // finished early in the month
    ];
    const f = kpiFigures(rows, 30, SEPTEMBER, NOW, { A: status("idle"), B: status("inactive") });
    expect(f.live).toBe(false);
    expect(f.at).toBe(SEPTEMBER.end - 1);
    expect(f.activeTestIds).toEqual([rows[0].stats.tests[0].id]);
    expect(f.machine).toBe("past");
    expect(f.idleChamberIds).toEqual([]);
    expect(f.inactiveChamberIds).toEqual([]);
    // A card picked for a range without the figure is dropped.
    expect(liveFocus("idle", f)).toBeNull();
  });

  it("picking Active shows just those tests, on their chambers; Idle and Inactive their chambers", () => {
    const running = test("A", "running", NOW - H, NOW + H);
    const rows = [row("A", [running, test("A", "planned", NOW + 2 * H, NOW + 3 * H)]), row("B", [test("B", "planned", NOW + H, NOW + 2 * H)])];
    const f = kpiFigures(rows, 10, OCTOBER, NOW, { A: status("running"), B: status("idle") });
    const all = rows.flatMap((r) => r.stats.tests);
    const none: WorkloadFilters = { chamberIds: [], testTypes: [], productCategories: [], testStatuses: [] };
    const picked = withFocus(none, "active", f, all);
    expect(picked.testIds).toEqual([running.id]);
    expect(picked.chamberIds).toEqual(["A"]);
    expect(withFocus(none, "idle", f, all).chamberIds).toEqual(["B"]);
  });
});

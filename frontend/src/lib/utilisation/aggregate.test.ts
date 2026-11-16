import { describe, expect, it } from "vitest";
import { CHAMBERS } from "@/services/data-source/iosense/config";
import { toChamber, toTestRuns } from "@/services/data-source/iosense/adapter";
import { TEST_LOGS } from "@/tests/fixtures/testLogs";
import { buildDashboardModel, chamberStats, createEngine, type WorkloadFilters } from "./aggregate";
import { buildPeriod, type Granularity, type PresetId } from "./periods";

const preset = (granularity: Granularity, id: PresetId) => buildPeriod({ granularity, selection: { kind: "preset", preset: id }, now: NOW });
const custom = (granularity: Granularity, start: number, end: number) => buildPeriod({ granularity, selection: { kind: "custom", start, end }, now: NOW });
import type { WorkloadDataset } from "@/types/domain";

const NOW = new Date(2026, 9, 1, 10, 0).getTime(); // Thu 01 Oct 2026, 10:00 local
const ALL: WorkloadFilters = { chamberIds: [], testType: "all", productCategory: "all", testStatus: "all" };
/** The made-up IOsense rows (tests/fixtures), read as the live source reads them; history reaches back before the chambers were added. */
const data: WorkloadDataset = {
  asOf: NOW,
  chambers: CHAMBERS.map(toChamber),
  tests: toTestRuns([...TEST_LOGS], NOW).tests,
  downtime: [],
  coverage: { historyFrom: Date.parse("2024-12-01T00:00:00Z"), planningHorizon: Date.parse("2026-12-31T00:00:00Z") },
};
const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe("test data", () => {
  it("has LG's 12 chambers with running, planned and completed tests", () => {
    expect(data.chambers).toHaveLength(12);
    expect(new Set(data.tests.map((t) => t.status))).toEqual(new Set(["running", "planned", "completed", "cancelled"]));
  });
});

describe("utilisation engine", () => {
  const engine = createEngine(data, ALL);

  it("balances occupied + downtime + idle = in-service hours", () => {
    for (const [g, id] of [["day", "today"], ["week", "currentWeek"], ["month", "currentMonth"]] as const) {
      const period = preset(g, id);
      for (const idx of engine.chambersInScope) {
        const s = chamberStats(engine, idx, period);
        if (!s.hasData) continue;
        close(s.occupiedHours + s.otherOccupiedHours + s.downtimeHours + s.idleHours, s.inServiceHours);
        close(s.occupiedActualHours + s.occupiedPlannedHours, s.occupiedHours);
        expect(s.utilisation!).toBeGreaterThanOrEqual(0);
        expect(s.utilisation!).toBeLessThanOrEqual(100);
      }
    }
  });

  it("heatmap cells sum to the chamber period total", () => {
    const model = buildDashboardModel(engine, preset("week", "currentWeek"));
    for (const row of model.heatmap.rows) {
      const sum = row.cells.reduce((a, c) => a + c.stats.occupiedHours, 0);
      close(sum, row.total.occupiedHours);
    }
    expect(model.heatmap.buckets).toHaveLength(7);
  });

  it("utilisation is consistent with occupied hours", () => {
    const model = buildDashboardModel(engine, preset("month", "currentMonth"));
    const { total } = model.kpis;
    close(total.utilisation!, (total.occupiedHours / total.capacityHours) * 100);
  });

  it("reports N/A (null) outside data coverage instead of 0%", () => {
    const farFuture = custom("week", NOW + 120 * 86_400_000, NOW + 127 * 86_400_000);
    const model = buildDashboardModel(engine, farFuture);
    expect(model.kpis.total.hasData).toBe(false);
    expect(model.kpis.total.utilisation).toBeNull();
  });

  it("excludes a chamber before it was commissioned", () => {
    const commissioned = data.chambers.find((c) => c.inServiceFrom > data.coverage.historyFrom)!;
    const before = custom("week", commissioned.inServiceFrom - 30 * 86_400_000, commissioned.inServiceFrom - 23 * 86_400_000);
    const s = chamberStats(engine, engine.byId.get(commissioned.id)!, before);
    expect(s.hasData).toBe(false);
  });

  it("test filters narrow occupied hours but not physical idle time", () => {
    const period = preset("month", "currentMonth");
    const filtered = buildDashboardModel(createEngine(data, { ...ALL, testType: "Reliability" }), period);
    const all = buildDashboardModel(engine, period);
    expect(filtered.kpis.total.occupiedHours).toBeLessThan(all.kpis.total.occupiedHours);
    close(filtered.kpis.total.idleHours, all.kpis.total.idleHours);
  });
});

describe("parallel tests in one chamber", () => {
  const H = 3_600_000;
  const t0 = new Date(2026, 9, 5, 0, 0).getTime();
  const chamber = data.chambers[0];
  const run = (id: string, startH: number, endH: number) => ({
    id,
    chamberId: chamber.id,
    testName: id,
    testType: "MP",
    productCategory: "AC - Air Conditioner",
    partName: "p",
    partNumber: "n",
    supplier: "s",
    quantity: 1,
    plannedStart: t0 + startH * H,
    plannedEnd: t0 + endH * H,
    actualStart: t0 + startH * H,
    actualEnd: t0 + endH * H,
    status: "completed" as const,
  });
  // Three parts tested at the same time for 10 h, one more later on its own.
  const parallel = { ...data, chambers: [chamber], tests: [run("a", 0, 10), run("b", 0, 10), run("c", 2, 8), run("d", 20, 22)], downtime: [] };

  it("counts shared time once, so utilisation never exceeds 100%", () => {
    const engine = createEngine(parallel, ALL);
    const s = chamberStats(engine, engine.byId.get(chamber.id)!, { start: t0, end: t0 + 24 * H }, true);
    close(s.occupiedHours, 12);
    close(s.utilisation!, 50);
    expect(s.tests).toHaveLength(4);
    close(s.occupiedHours + s.otherOccupiedHours + s.idleHours + s.downtimeHours, 24);
  });
});

describe("a test stored as Completed with future dates", () => {
  it("is counted once where it overlaps planned work, so utilisation stays within 100%", () => {
    const H = 3_600_000;
    const chamber = data.chambers[0];
    const t0 = NOW + 24 * H; // tomorrow
    const base = { chamberId: chamber.id, testType: "MP", productCategory: "AC - Air Conditioner", partName: "p", partNumber: "n", supplier: "s", quantity: 1 };
    const done = { ...base, id: "done", testName: "done", plannedStart: t0, plannedEnd: t0 + 10 * H, actualStart: t0, actualEnd: t0 + 10 * H, status: "completed" as const };
    const planned = { ...base, id: "planned", testName: "planned", plannedStart: t0, plannedEnd: t0 + 10 * H, status: "planned" as const };
    const engine = createEngine({ ...data, chambers: [chamber], tests: [done, planned], downtime: [] }, ALL);
    const s = chamberStats(engine, engine.byId.get(chamber.id)!, { start: t0, end: t0 + 10 * H });
    close(s.occupiedHours, 10);
    close(s.utilisation!, 100);
    close(s.occupiedActualHours + s.occupiedPlannedHours, s.occupiedHours);
  });
});

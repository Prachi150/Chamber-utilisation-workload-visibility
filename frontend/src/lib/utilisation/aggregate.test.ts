import { describe, expect, it } from "vitest";
import { generateMockWorkload } from "@/services/data-source/mock/generator";
import { buildDashboardModel, chamberStats, createEngine, type WorkloadFilters } from "./aggregate";
import { displaySpan } from "./intervals";
import { buildPeriod, type Granularity, type PresetId } from "./periods";

const preset = (granularity: Granularity, id: PresetId) => buildPeriod({ granularity, selection: { kind: "preset", preset: id }, now: NOW });
const custom = (granularity: Granularity, start: number, end: number) => buildPeriod({ granularity, selection: { kind: "custom", start, end }, now: NOW });
import type { WorkloadDataset } from "@/types/domain";

const NOW = new Date(2026, 9, 1, 10, 0).getTime(); // Thu 01 Oct 2026, 10:00 local
const ALL: WorkloadFilters = { chamberId: "all", testType: "all", productCategory: "all", testStatus: "all" };
const data: WorkloadDataset = generateMockWorkload(NOW);
const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe("mock workload", () => {
  it("has 20 chambers with varied states", () => {
    expect(data.chambers).toHaveLength(20);
    const statuses = new Set(data.tests.map((t) => t.status));
    expect(statuses).toEqual(new Set(["running", "planned", "completed"]));
    expect(data.downtime.some((d) => d.start <= NOW && d.end > NOW)).toBe(true);
  });

  it("never overlaps occupancy and downtime within a chamber", () => {
    for (const chamber of data.chambers) {
      const spans = [
        ...data.tests.filter((t) => t.chamberId === chamber.id).map(displaySpan),
        ...data.downtime.filter((d) => d.chamberId === chamber.id).map((d) => ({ start: d.start, end: d.end })),
      ].sort((a, b) => a.start - b.start);
      for (let i = 1; i < spans.length; i++) expect(spans[i].start).toBeGreaterThanOrEqual(spans[i - 1].end);
    }
  });

  it("is deterministic for the same clock", () => {
    expect(generateMockWorkload(NOW).tests.length).toBe(data.tests.length);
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
    const filtered = buildDashboardModel(createEngine(data, { ...ALL, testType: "Damp Heat" }), period);
    const all = buildDashboardModel(engine, period);
    expect(filtered.kpis.total.occupiedHours).toBeLessThan(all.kpis.total.occupiedHours);
    close(filtered.kpis.total.idleHours, all.kpis.total.idleHours);
  });
});

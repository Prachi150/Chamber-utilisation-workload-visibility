import type {
  Chamber,
  DowntimeEvent,
  DowntimeReason,
  ProductCategory,
  TestRun,
  TestStatus,
  TestType,
  WorkloadDataset,
} from "@/types/domain";
import { ACTIVE_DEFINITION, type UtilisationDefinition } from "./definition";
import { displaySpan, downtimeSegments, HOUR_MS, occupancySegments, overlapHours, unionHours, type Segment } from "./intervals";
import type { Bucket, Period, Range } from "./periods";

/* ------------------------------------------------------------------ */
/* Filters                                                             */
/* ------------------------------------------------------------------ */

export interface WorkloadFilters {
  /** Chambers in scope; empty means all chambers. */
  chamberIds: string[];
  /** Each of these: the values a test may have; empty means any. */
  testTypes: TestType[];
  productCategories: ProductCategory[];
  testStatuses: TestStatus[];
  /** Only these tests (a KPI card's pick); absent means no such limit. */
  testIds?: string[];
}

export const hasTestFilters = (f: WorkloadFilters) =>
  f.testTypes.length > 0 || f.productCategories.length > 0 || f.testStatuses.length > 0;

const anyOf = <T,>(allowed: T[], v: T) => allowed.length === 0 || allowed.includes(v);

const testMatches = (t: TestRun, f: WorkloadFilters) =>
  anyOf(f.testTypes, t.testType) &&
  anyOf(f.productCategories, t.productCategory) &&
  anyOf(f.testStatuses, t.status) &&
  (!f.testIds || f.testIds.includes(t.id));

/* ------------------------------------------------------------------ */
/* Window statistics                                                   */
/* ------------------------------------------------------------------ */

export interface WindowStats {
  /** False when the window lies outside data coverage or service life. */
  hasData: boolean;
  inServiceHours: number;
  capacityHours: number;
  occupiedHours: number;
  occupiedActualHours: number;
  occupiedPlannedHours: number;
  otherOccupiedHours: number;
  downtimeHours: number;
  downtimeByReason: Record<DowntimeReason, number>;
  idleHours: number;
  utilisation: number | null;
  /** Filter-matching tests that overlap the window. */
  tests: TestRun[];
  downtime: DowntimeEvent[];
}

interface ChamberIndex {
  chamber: Chamber;
  tests: { test: TestRun; matches: boolean; segments: Segment[] }[];
  downtime: { event: DowntimeEvent; segments: Segment[] }[];
}

export interface Engine {
  now: number;
  definition: UtilisationDefinition;
  filters: WorkloadFilters;
  dataset: WorkloadDataset;
  chambersInScope: ChamberIndex[];
  byId: Map<string, ChamberIndex>;
}

export function createEngine(
  dataset: WorkloadDataset,
  filters: WorkloadFilters,
  definition: UtilisationDefinition = ACTIVE_DEFINITION,
): Engine {
  const now = dataset.asOf;
  const byId = new Map<string, ChamberIndex>();
  for (const chamber of dataset.chambers) byId.set(chamber.id, { chamber, tests: [], downtime: [] });
  for (const test of dataset.tests) {
    byId.get(test.chamberId)?.tests.push({ test, matches: testMatches(test, filters), segments: occupancySegments(test, now) });
  }
  for (const event of dataset.downtime) {
    byId.get(event.chamberId)?.downtime.push({ event, segments: downtimeSegments(event, now) });
  }
  const chambersInScope = [...byId.values()]
    .filter((c) => filters.chamberIds.length === 0 || filters.chamberIds.includes(c.chamber.id))
    .sort((a, b) => a.chamber.name.localeCompare(b.chamber.name, undefined, { numeric: true }));
  return { now, definition, filters, dataset, chambersInScope, byId };
}

const emptyReasons = (): Record<DowntimeReason, number> => ({ maintenance: 0, calibration: 0, breakdown: 0 });

/** Clamp a window to what the chamber and data source can speak for. */
function effectiveWindow(engine: Engine, chamber: Chamber, w: Range): Range | null {
  const own = engine.dataset.coverage.byChamber?.[chamber.id];
  if (own === null) return null; // no data for this chamber at all
  const { historyFrom, planningHorizon } = own ?? engine.dataset.coverage;
  const start = Math.max(w.start, chamber.inServiceFrom, historyFrom);
  const end = Math.min(w.end, chamber.inServiceTo ?? Infinity, planningHorizon);
  return end > start ? { start, end } : null;
}

export function chamberStats(engine: Engine, idx: ChamberIndex, w: Range, collect = false): WindowStats {
  const eff = effectiveWindow(engine, idx.chamber, w);
  const stats: WindowStats = {
    hasData: !!eff,
    inServiceHours: 0,
    capacityHours: 0,
    occupiedHours: 0,
    occupiedActualHours: 0,
    occupiedPlannedHours: 0,
    otherOccupiedHours: 0,
    downtimeHours: 0,
    downtimeByReason: emptyReasons(),
    idleHours: 0,
    utilisation: null,
    tests: [],
    downtime: [],
  };
  if (!eff) return stats;
  stats.inServiceHours = (eff.end - eff.start) / HOUR_MS;

  // A chamber can hold several tests at once, so occupancy is the union of their
  // time, never the sum. Actual time is normally before now and planned after it, but
  // a row stored as "Completed" with future dates overlaps planned work, so the total
  // is one union and planned counts only what actual time does not already cover.
  const matchedActual: Range[] = [];
  const matchedPlanned: Range[] = [];
  const anyTest: Range[] = [];
  for (const { test, matches, segments } of idx.tests) {
    let touches = false;
    for (const seg of segments) {
      const start = Math.max(seg.start, eff.start);
      const end = Math.min(seg.end, eff.end);
      if (end <= start) continue;
      touches = true;
      anyTest.push({ start, end });
      if (matches) (seg.kind === "actual" ? matchedActual : matchedPlanned).push({ start, end });
    }
    // Cancelled tests have no chamber time but are still listed and drawn where they were booked.
    if (!segments.length) {
      const span = displaySpan(test);
      touches = span.start < eff.end && span.end > eff.start;
    }
    if (collect && matches && touches) stats.tests.push(test);
  }
  stats.occupiedActualHours = unionHours(matchedActual);
  stats.occupiedHours = unionHours([...matchedActual, ...matchedPlanned]);
  stats.occupiedPlannedHours = stats.occupiedHours - stats.occupiedActualHours;
  // Time used only by tests outside the active filters.
  stats.otherOccupiedHours = Math.max(0, unionHours(anyTest) - stats.occupiedHours);
  for (const { event, segments } of idx.downtime) {
    let hours = 0;
    for (const seg of segments) hours += overlapHours(seg, eff.start, eff.end);
    if (!hours) continue;
    stats.downtimeHours += hours;
    stats.downtimeByReason[event.reason] += hours;
    if (collect) stats.downtime.push(event);
  }
  const inputs = {
    inServiceHours: stats.inServiceHours,
    occupiedHours: stats.occupiedHours,
    otherOccupiedHours: stats.otherOccupiedHours,
    downtimeHours: stats.downtimeHours,
  };
  stats.capacityHours = engine.definition.capacityHours(inputs);
  stats.idleHours = engine.definition.idleHours(inputs);
  stats.utilisation = engine.definition.utilisation(inputs);
  return stats;
}

/** Sum stats across chambers and re-derive utilisation from the totals. */
export function combineStats(engine: Engine, list: WindowStats[]): WindowStats {
  const withData = list.filter((s) => s.hasData);
  const total: WindowStats = {
    hasData: withData.length > 0,
    inServiceHours: 0,
    capacityHours: 0,
    occupiedHours: 0,
    occupiedActualHours: 0,
    occupiedPlannedHours: 0,
    otherOccupiedHours: 0,
    downtimeHours: 0,
    downtimeByReason: emptyReasons(),
    idleHours: 0,
    utilisation: null,
    tests: [],
    downtime: [],
  };
  for (const s of withData) {
    total.inServiceHours += s.inServiceHours;
    total.occupiedHours += s.occupiedHours;
    total.occupiedActualHours += s.occupiedActualHours;
    total.occupiedPlannedHours += s.occupiedPlannedHours;
    total.otherOccupiedHours += s.otherOccupiedHours;
    total.downtimeHours += s.downtimeHours;
    (Object.keys(s.downtimeByReason) as DowntimeReason[]).forEach((r) => (total.downtimeByReason[r] += s.downtimeByReason[r]));
    total.tests.push(...s.tests);
    total.downtime.push(...s.downtime);
  }
  if (total.hasData) {
    const inputs = {
      inServiceHours: total.inServiceHours,
      occupiedHours: total.occupiedHours,
      otherOccupiedHours: total.otherOccupiedHours,
      downtimeHours: total.downtimeHours,
    };
    total.capacityHours = engine.definition.capacityHours(inputs);
    total.idleHours = engine.definition.idleHours(inputs);
    total.utilisation = engine.definition.utilisation(inputs);
  }
  return total;
}

/* ------------------------------------------------------------------ */
/* Live chamber state                                                  */
/* ------------------------------------------------------------------ */

export type ChamberLiveState = "running" | "down" | "idle";

export interface ChamberNow {
  state: ChamberLiveState;
  currentTest?: TestRun;
  /** Tests running right now (a chamber can hold several). */
  runningCount: number;
  currentDowntime?: DowntimeEvent;
  /** When the current occupancy is expected to end. */
  busyUntil?: number;
  /** Next planned test (start pending or future). */
  nextTest?: TestRun;
  /** Next scheduled downtime after the chamber frees up. */
  nextDowntime?: DowntimeEvent;
  /** Idle since (last occupancy end). */
  idleSince?: number;
}

export function chamberNow(engine: Engine, idx: ChamberIndex): ChamberNow {
  const { now } = engine;
  // Several tests can run side by side; the chamber is busy until the last one ends.
  const runningTests = idx.tests.map((t) => t.test).filter((t) => t.status === "running");
  const running = runningTests.sort((a, b) => displaySpan(b).end - displaySpan(a).end)[0];
  const down = idx.downtime.find(({ event }) => event.start <= now && event.end > now)?.event;
  // A test in LG's "Downtime" status also means the chamber is stopped right now.
  const downTest = idx.tests.map((t) => t.test).find((t) => t.status === "downtime");
  const busyUntil = running ? displaySpan(running).end : (down?.end ?? (downTest ? displaySpan(downTest).end : undefined));
  const after = busyUntil ?? now;
  const nextTest = idx.tests
    .map((t) => t.test)
    .filter((t) => t.status === "planned")
    .sort((a, b) => a.plannedStart - b.plannedStart)[0];
  const nextDowntime = idx.downtime
    .map((d) => d.event)
    .filter((d) => d.start >= after)
    .sort((a, b) => a.start - b.start)[0];
  let idleSince: number | undefined;
  if (!running && !down && !downTest) {
    const ends = [
      ...idx.tests.filter(({ test }) => test.status === "completed").map(({ test }) => test.actualEnd ?? 0),
      ...idx.downtime.filter(({ event }) => event.end <= now).map(({ event }) => event.end),
    ];
    idleSince = ends.length ? Math.max(...ends) : undefined;
  }
  return {
    // A test in "Downtime" means the chamber has stopped, whatever else is booked in it.
    state: downTest ? "down" : running ? "running" : down ? "down" : "idle",
    currentTest: running,
    runningCount: runningTests.length,
    currentDowntime: down,
    busyUntil,
    nextTest,
    nextDowntime,
    idleSince,
  };
}

/* ------------------------------------------------------------------ */
/* Dashboard model                                                     */
/* ------------------------------------------------------------------ */

export type PeriodPhase = "past" | "current" | "future";

export const phaseOf = (r: Range, now: number): PeriodPhase => (r.end <= now ? "past" : r.start >= now ? "future" : "current");

export interface KpiModel {
  phase: PeriodPhase;
  total: WindowStats;
  utilisationToDate: number | null;
  previousUtilisation: number | null;
  activeChambers: number;
  chambersInService: number;
  runningNow: number;
  downNow: number;
}

export interface ChamberRow {
  chamber: Chamber;
  stats: WindowStats;
}

export interface HeatmapCell {
  bucket: Bucket;
  phase: PeriodPhase;
  stats: WindowStats;
}

export interface HeatmapRow {
  chamber: Chamber;
  cells: HeatmapCell[];
  total: WindowStats;
}

export interface TrendPoint {
  bucket: Bucket;
  phase: PeriodPhase;
  stats: WindowStats;
  previousUtilisation: number | null;
  previousLabel?: string;
}

export interface PlannedActualRow {
  chamber: Chamber;
  plannedHours: number;
  actualHours: number;
  hasData: boolean;
}

export interface PlannedActualModel {
  /** The elapsed slice of the period the comparison covers. */
  window: Range | null;
  rows: PlannedActualRow[];
  plannedTotal: number;
  actualTotal: number;
}

export interface AvailabilityRow {
  chamber: Chamber;
  now: ChamberNow;
  /** Hours from becoming free to the next booking (null = open-ended). */
  freeWindowHours: number | null;
}

export type WorkloadRowStatus = TestStatus | "idle" | "down";

export interface WorkloadRow {
  id: string;
  chamber: Chamber;
  test?: TestRun;
  downtime?: DowntimeEvent;
  testName: string;
  productCategory?: ProductCategory;
  partName?: string;
  testType?: TestType;
  start?: number;
  end?: number;
  durationHours?: number;
  status: WorkloadRowStatus;
}

export interface DashboardModel {
  period: Period;
  now: number;
  phase: PeriodPhase;
  kpis: KpiModel;
  chamberRows: ChamberRow[];
  heatmap: { buckets: Bucket[]; rows: HeatmapRow[]; plant: HeatmapCell[] };
  trend: TrendPoint[];
  plannedVsActual: PlannedActualModel;
  availability: AvailabilityRow[];
  workload: WorkloadRow[];
}

export function buildDashboardModel(engine: Engine, period: Period): DashboardModel {
  const { now } = engine;
  const scope = engine.chambersInScope;
  const phase = phaseOf(period, now);

  // Per-chamber period totals.
  const chamberRows: ChamberRow[] = scope.map((idx) => ({ chamber: idx.chamber, stats: chamberStats(engine, idx, period, true) }));
  const total = combineStats(engine, chamberRows.map((r) => r.stats));

  const toDateWindow = phase === "current" ? { start: period.start, end: now } : null;
  const toDate = toDateWindow ? combineStats(engine, scope.map((idx) => chamberStats(engine, idx, toDateWindow))) : null;
  const previous = combineStats(engine, scope.map((idx) => chamberStats(engine, idx, period.previous)));

  const live = scope.map((idx) => chamberNow(engine, idx));
  const kpis: KpiModel = {
    phase,
    total,
    utilisationToDate: toDate?.utilisation ?? null,
    previousUtilisation: previous.utilisation,
    activeChambers: chamberRows.filter((r) => r.stats.occupiedHours > 0).length,
    chambersInService: chamberRows.filter((r) => r.stats.hasData).length,
    runningNow: live.filter((l) => l.state === "running").length,
    downNow: live.filter((l) => l.state === "down").length,
  };

  // Heatmap & trend share buckets.
  const heatRows: HeatmapRow[] = scope.map((idx, i) => ({
    chamber: idx.chamber,
    total: chamberRows[i].stats,
    cells: period.buckets.map((bucket) => ({ bucket, phase: phaseOf(bucket, now), stats: chamberStats(engine, idx, bucket) })),
  }));
  const plant: HeatmapCell[] = period.buckets.map((bucket, b) => ({
    bucket,
    phase: phaseOf(bucket, now),
    stats: combineStats(engine, heatRows.map((r) => r.cells[b].stats)),
  }));

  const offset = period.start - period.previous.start;
  const trend: TrendPoint[] = plant.map((cell) => {
    const prevWindow = { start: cell.bucket.start - offset, end: cell.bucket.end - offset };
    const prevInside = prevWindow.start >= period.previous.start && prevWindow.start < period.previous.end;
    const prev = prevInside ? combineStats(engine, scope.map((idx) => chamberStats(engine, idx, prevWindow))) : null;
    return {
      bucket: cell.bucket,
      phase: cell.phase,
      stats: cell.stats,
      previousUtilisation: prev?.utilisation ?? null,
    };
  });

  return {
    period,
    now,
    phase,
    kpis,
    chamberRows,
    heatmap: { buckets: period.buckets, rows: heatRows, plant },
    trend,
    plannedVsActual: buildPlannedVsActual(engine, period),
    availability: buildAvailability(engine),
    workload: buildWorkload(chamberRows),
  };
}

/**
 * Planned vs actual chamber-hours over the elapsed part of the period.
 * Planned = overlap of each test's planned slot; Actual = recorded run time.
 */
function buildPlannedVsActual(engine: Engine, period: Period): PlannedActualModel {
  const end = Math.min(period.end, engine.now);
  const window = end > period.start ? { start: period.start, end } : null;
  if (!window) return { window: null, rows: [], plannedTotal: 0, actualTotal: 0 };
  let plannedTotal = 0;
  let actualTotal = 0;
  const rows = engine.chambersInScope.map((idx) => {
    const eff = effectiveWindow(engine, idx.chamber, window);
    let planned = 0;
    let actual = 0;
    if (eff) {
      for (const { test, matches, segments } of idx.tests) {
        if (!matches) continue;
        planned += overlapHours({ start: test.plannedStart, end: test.plannedEnd }, eff.start, eff.end);
        for (const seg of segments) if (seg.kind === "actual") actual += overlapHours(seg, eff.start, eff.end);
      }
    }
    plannedTotal += planned;
    actualTotal += actual;
    return { chamber: idx.chamber, plannedHours: planned, actualHours: actual, hasData: !!eff };
  });
  return { window, rows, plannedTotal, actualTotal };
}

/**
 * Forward-looking availability. Uses all scheduled work (occupancy is
 * physical), restricted to chambers in scope and – when a test type is
 * selected – to chambers capable of running it.
 */
function buildAvailability(engine: Engine): AvailabilityRow[] {
  const { testTypes } = engine.filters;
  return engine.chambersInScope
    .filter((idx) => (idx.chamber.inServiceTo ?? Infinity) > engine.now && idx.chamber.inServiceFrom <= engine.now)
    .filter((idx) => !testTypes.length || !idx.chamber.supportedTestTypes || testTypes.some((t) => idx.chamber.supportedTestTypes!.includes(t)))
    .map((idx) => {
      const now = chamberNow(engine, idx);
      const freeFrom = now.busyUntil ?? engine.now;
      const nextStarts = [now.nextTest?.plannedStart, now.nextDowntime?.start].filter((v): v is number => v != null);
      const nextStart = nextStarts.length ? Math.min(...nextStarts) : null;
      return {
        chamber: idx.chamber,
        now,
        freeWindowHours: nextStart == null ? null : Math.max(0, (nextStart - freeFrom) / HOUR_MS),
      };
    })
    .sort((a, b) => (a.now.busyUntil ?? engine.now) - (b.now.busyUntil ?? engine.now) || a.chamber.name.localeCompare(b.chamber.name));
}

/** Tests overlapping the period. Chamber idle/down state lives in the availability panel. */
function buildWorkload(rows: ChamberRow[]): WorkloadRow[] {
  const out: WorkloadRow[] = [];
  rows.forEach(({ chamber, stats }) => {
    for (const test of stats.tests) {
      const span = displaySpan(test);
      out.push({
        id: test.id,
        chamber,
        test,
        testName: test.testName,
        productCategory: test.productCategory,
        partName: test.partName,
        testType: test.testType,
        start: span.start,
        end: span.end,
        durationHours: (span.end - span.start) / HOUR_MS,
        status: test.status,
      });
    }
  });
  return out;
}

/** Drill-down for one chamber over an arbitrary window. */
export function chamberWindowDetail(engine: Engine, chamberId: string, w: Range) {
  const idx = engine.byId.get(chamberId);
  if (!idx) return null;
  return { chamber: idx.chamber, stats: chamberStats(engine, idx, w, true), now: chamberNow(engine, idx) };
}

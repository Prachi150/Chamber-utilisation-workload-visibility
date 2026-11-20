import type { TestRun } from "@/types/domain";
import type { ChamberRow, WorkloadFilters } from "./aggregate";
import { occupancySegments } from "./intervals";
import type { Range } from "./periods";

/**
 * The headline KPIs. Utilisation and Inactive describe the whole range; Active and Idle are a
 * snapshot – right now, or, for a range wholly in the past or future, its nearest moment (the
 * last minute of a past range, the first of a future one), so they never read as "nothing running"
 * just because the range is over.
 *
 * Cancelled tests never count: a chamber whose only test was cancelled was not used.
 * A test in Downtime still holds its chamber, so it is active and its chamber is not idle.
 */
export interface KpiFigures {
  /** Occupied ÷ available hours over the range, chambers in scope; null without data. */
  utilisation: number | null;
  /** The moment Active and Idle describe. */
  at: number;
  /** True when `at` is now (the range includes today). */
  live: boolean;
  /** Tests holding a chamber at `at`: In Progress or in Downtime. */
  activeTestIds: string[];
  /** Chambers with tests booked in the range but none running at `at`. */
  idleChamberIds: string[];
  /** Chambers with nothing booked in the range. */
  inactiveChamberIds: string[];
}

/** A KPI card picked to narrow the dashboard to what it counts. */
export type KpiFocus = "active" | "idle" | "inactive";

export function kpiFigures(rows: ChamberRow[], utilisation: number | null, range: Range, now: number): KpiFigures {
  const at = Math.min(Math.max(now, range.start), range.end - 1);
  const live = at === now;
  // Now, LG's own status says what is running; at another moment, whether the test held the chamber then.
  const holds = (t: TestRun) =>
    live ? t.status === "running" || t.status === "downtime" : occupancySegments(t, now).some((s) => s.start <= at && at < s.end);

  const measured = rows.filter((r) => r.stats.hasData);
  const booked = (r: ChamberRow) => r.stats.tests.filter((t) => t.status !== "cancelled");
  const active = measured.flatMap((r) => booked(r).filter(holds));
  return {
    utilisation,
    at,
    live,
    activeTestIds: active.map((t) => t.id),
    idleChamberIds: measured.filter((r) => booked(r).length > 0 && !booked(r).some(holds)).map((r) => r.chamber.id),
    inactiveChamberIds: measured.filter((r) => booked(r).length === 0).map((r) => r.chamber.id),
  };
}

/** The card picked, if it still counts anything: an empty pick would otherwise read as "all chambers". */
export function liveFocus(focus: KpiFocus | null, f: KpiFigures): KpiFocus | null {
  const size = { active: f.activeTestIds.length, idle: f.idleChamberIds.length, inactive: f.inactiveChamberIds.length };
  return focus && size[focus] > 0 ? focus : null;
}

/** The filters with the picked card applied on top. Active shows just those tests, on their chambers. */
export function withFocus<T extends WorkloadFilters>(filters: T, focus: KpiFocus | null, f: KpiFigures, tests: TestRun[]): T {
  if (focus === "active") {
    const ids = new Set(f.activeTestIds);
    const chamberIds = [...new Set(tests.filter((t) => ids.has(t.id)).map((t) => t.chamberId))];
    return { ...filters, testIds: f.activeTestIds, chamberIds };
  }
  if (focus === "idle") return { ...filters, chamberIds: f.idleChamberIds };
  if (focus === "inactive") return { ...filters, chamberIds: f.inactiveChamberIds };
  return filters;
}

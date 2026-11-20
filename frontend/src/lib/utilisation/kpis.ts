import type { TestRun } from "@/types/domain";
import type { ChamberStatus } from "@/lib/chamberState";
import type { ChamberRow, WorkloadFilters } from "./aggregate";
import { occupancySegments } from "./intervals";
import type { Range } from "./periods";

/**
 * The headline KPIs. Utilisation describes the whole range. Active is a snapshot of the tests
 * running – right now, or, for a range wholly in the past or future, its nearest moment (the last
 * minute of a past range, the first of a future one), so it never reads as "nothing running" just
 * because the range is over.
 *
 * Idle and Inactive describe the chambers themselves, right now, from each one's Runtime signal
 * (D20): idle = switched on with no test running, inactive = switched off. There is no such
 * signal for another moment, so for a range that does not include today they are not given.
 *
 * Cancelled tests never count. A test in Downtime still holds its chamber, so it is active.
 */
export interface KpiFigures {
  /** Occupied ÷ available hours over the range, chambers in scope; null without data. */
  utilisation: number | null;
  /** The moment Active describes. */
  at: number;
  /** True when `at` is now (the range includes today). */
  live: boolean;
  /** Tests holding a chamber at `at`: In Progress or in Downtime. */
  activeTestIds: string[];
  /** "ready": Idle and Inactive are counted; "loading": the Runtime signals are on their way; "past": the range is not now. */
  machine: "ready" | "loading" | "past";
  /** Chambers switched on with no test running (empty unless `machine` is "ready"). */
  idleChamberIds: string[];
  /** Chambers switched off (empty unless `machine` is "ready"). */
  inactiveChamberIds: string[];
}

/** A KPI card picked to narrow the dashboard to what it counts. */
export type KpiFocus = "active" | "idle" | "inactive";

export function kpiFigures(
  rows: ChamberRow[],
  utilisation: number | null,
  range: Range,
  now: number,
  states: Record<string, ChamberStatus> | undefined,
): KpiFigures {
  const at = Math.min(Math.max(now, range.start), range.end - 1);
  const live = at === now;
  // Now, LG's own status says what is running; at another moment, whether the test held the chamber then.
  const holds = (t: TestRun) =>
    live ? t.status === "running" || t.status === "downtime" : occupancySegments(t, now).some((s) => s.start <= at && at < s.end);

  const measured = rows.filter((r) => r.stats.hasData);
  const active = measured.flatMap((r) => r.stats.tests.filter((t) => t.status !== "cancelled" && holds(t)));
  const machine = !live ? "past" : states ? "ready" : "loading";
  const inState = (state: ChamberStatus["state"]) => (machine === "ready" ? rows.filter((r) => states?.[r.chamber.id]?.state === state).map((r) => r.chamber.id) : []);
  return {
    utilisation,
    at,
    live,
    activeTestIds: active.map((t) => t.id),
    machine,
    idleChamberIds: inState("idle"),
    inactiveChamberIds: inState("inactive"),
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

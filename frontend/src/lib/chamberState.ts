import type { Chamber, LiveReadings, TestRun } from "@/types/domain";

/**
 * What a chamber is doing right now, from its Runtime signal (D20) and LG's test logs:
 * running = switched on with a test In Progress or in Downtime; idle = switched on, no test
 * running; inactive = switched off, whatever the logs say.
 */
export type ChamberState = "running" | "idle" | "inactive";

export interface ChamberStatus {
  state: ChamberState;
  /** Tests In Progress or in Downtime in it now, per LG's logs (listed even when it is switched off). */
  tests: TestRun[];
  /** When the Runtime signal was last reported. */
  at: number | null;
}

/** "THB Test in Downtime, Heat shock In Progress": the tests the log has running in a chamber. */
export const loggedTests = (s: ChamberStatus) => s.tests.map((t) => `${t.testName} ${t.status === "downtime" ? "in Downtime" : "In Progress"}`).join(", ");

/** Each chamber's status; chambers without a Runtime signal are left out. Undefined until the readings are in. */
export function chamberStates(chambers: Chamber[], tests: TestRun[], readings: LiveReadings | undefined): Record<string, ChamberStatus> | undefined {
  if (!readings) return undefined;
  const out: Record<string, ChamberStatus> = {};
  for (const c of chambers) {
    const r = readings.byChamber[c.id];
    if (r?.running == null) continue;
    const on = tests.filter((t) => t.chamberId === c.id && (t.status === "running" || t.status === "downtime"));
    out[c.id] = { state: !r.running ? "inactive" : on.length ? "running" : "idle", tests: on, at: r.runningAt };
  }
  return out;
}

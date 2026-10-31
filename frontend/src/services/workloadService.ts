import type { MachineTime, WorkloadDataset, WorkloadQuery } from "@/types/domain";
import { AuthRequiredError, getDataSource } from "./data-source";
import type { Range } from "@/lib/utilisation/periods";
import { alignToColumns } from "@/lib/timeline/scale";

const DAY = 86_400_000;
/** Bookings this far ahead feed the chamber panel's "Next booking". */
const LOOKAHEAD = 60 * DAY;

/**
 * The window to load for a period: what the timeline can draw (it widens the range to whole
 * days, weeks or months). A range that reaches today also loads the weeks ahead, for the
 * chamber panel's "Next booking". Nothing more – long windows are slow in IOsense.
 */
export function loadWindow(period: Range, now: number): WorkloadQuery {
  const views = (["day", "week", "month"] as const).map((scale) => alignToColumns(period, scale));
  const from = Math.min(...views.map((v) => v.start));
  const to = Math.max(...views.map((v) => v.end));
  return from <= now && now < to ? { from, to: Math.max(to, now + LOOKAHEAD) } : { from, to };
}

/** Fetches what the dashboard needs for a period: its test runs, and run/stop time for exactly that range. */
export async function fetchWorkloadForPeriod(period: Range, options: { asOf?: number; signal?: AbortSignal } = {}): Promise<WorkloadDataset> {
  const now = options.asOf ?? Date.now();
  const { from, to } = loadWindow(period, now);
  const source = getDataSource();
  // Run/stop time is asked for the selected range exactly, so it matches the source's own pages.
  const [dataset, machineTime] = await Promise.all([
    source.getWorkload({ from, to }, { asOf: now, signal: options.signal }),
    source.getMachineTime?.({ from: period.start, to: period.end }, { signal: options.signal }).catch((e: unknown): MachineTime => {
      if (e instanceof AuthRequiredError || (e instanceof DOMException && e.name === "AbortError")) throw e;
      const reason = e instanceof Error ? e.message : String(e);
      return { window: { from: period.start, to: period.end }, byChamber: {}, note: `Runtime and downtime could not be loaded: ${reason}` };
    }),
  ]);
  return machineTime ? { ...dataset, machineTime } : dataset;
}

export { getDataSource };

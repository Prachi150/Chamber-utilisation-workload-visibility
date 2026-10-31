import type { MachineTime, WorkloadDataset } from "@/types/domain";
import { AuthRequiredError, getDataSource } from "./data-source";
import type { Period } from "@/lib/utilisation/periods";

const DAY = 86_400_000;

/**
 * Fetches everything the dashboard needs for a period in one request:
 * the period itself, the comparison period, and the forward window used by
 * the availability panel.
 */
export async function fetchWorkloadForPeriod(
  period: Pick<Period, "start" | "end" | "previous">,
  options: { asOf?: number; signal?: AbortSignal } = {},
): Promise<WorkloadDataset> {
  const now = options.asOf ?? Date.now();
  const from = Math.min(period.previous.start, now - 30 * DAY);
  const to = Math.max(period.end, now + 60 * DAY);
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

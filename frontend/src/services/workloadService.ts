import type { WorkloadDataset } from "@/types/domain";
import { getDataSource } from "./data-source";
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
  return getDataSource().getWorkload({ from, to }, { asOf: now, signal: options.signal });
}

export function isSyntheticSource() {
  return getDataSource().isSynthetic;
}

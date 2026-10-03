import type { WorkloadDataset, WorkloadQuery } from "@/types/domain";

/**
 * Port that every workload provider implements.
 *
 * The dashboard only ever talks to this interface. Swapping the mock for the
 * on-prem application means writing one adapter that maps its API responses
 * onto `WorkloadDataset` – no component changes.
 */
export interface ChamberDataSource {
  readonly id: string;
  /** True when the data is synthetic and must be labelled as such in the UI. */
  readonly isSynthetic: boolean;
  /**
   * Return every chamber plus all tests and downtime that overlap the
   * requested window. `asOf` defines "now" for status derivation.
   */
  getWorkload(query: WorkloadQuery, options?: { asOf?: number; signal?: AbortSignal }): Promise<WorkloadDataset>;
}

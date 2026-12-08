import type { LiveReadings, MachineTime, ResultReport, TestSuggestions, WorkloadDataset, WorkloadQuery } from "@/types/domain";

/**
 * Port that the workload provider implements. The dashboard only ever talks to this
 * interface; today the one implementation is the live IOsense API.
 */
export interface ChamberDataSource {
  /** Present when the source needs the user to sign in. */
  readonly auth?: {
    signIn(token: string): Promise<void>;
    /** A token passed in the link (`?token=…`), consumed once. */
    takeTokenFromUrl(): string | null;
    /** Where users get a token (the source's own web app). */
    readonly portalUrl?: string;
  };
  /**
   * Return every chamber plus all tests and downtime that overlap the
   * requested window. `asOf` defines "now" for status derivation.
   * Throws AuthRequiredError when the user must sign in.
   */
  getWorkload(query: WorkloadQuery, options?: { asOf?: number; signal?: AbortSignal }): Promise<WorkloadDataset>;
  /**
   * Run/stop time per chamber for exactly this window (the selected date range), when the
   * source reports it. `onProgress` receives the figures so far as chambers come in.
   * `asOf` defines "now" (which parts of the range are finished).
   * Throws AuthRequiredError like getWorkload; other failures become a note.
   */
  /** The chamber's own page in the source's web app for this range, or null when there is none. */
  chamberPageUrl?(chamberId: string, window: WorkloadQuery): string | null;
  /** Each chamber's latest set and actual temperature and humidity, when the source has them. */
  getReadings?(options?: { signal?: AbortSignal }): Promise<LiveReadings>;
  getMachineTime?(window: WorkloadQuery, options?: { asOf?: number; signal?: AbortSignal; onProgress?: (partial: MachineTime) => void }): Promise<MachineTime>;
  /**
   * Test items not started yet, from test plans created in this window, with the chambers the
   * source suggests for each as of now. Throws AuthRequiredError like getWorkload.
   */
  getSuggestions?(window: WorkloadQuery, options?: { asOf?: number; signal?: AbortSignal }): Promise<TestSuggestions>;
  /** A test plan's latest result report, or null when it has none. Throws AuthRequiredError like getWorkload. */
  getResultReport?(planId: string, options?: { signal?: AbortSignal }): Promise<ResultReport | null>;
}

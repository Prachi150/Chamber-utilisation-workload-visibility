import type { LiveReadings, MachineTime, WorkloadDataset, WorkloadQuery } from "@/types/domain";

/**
 * Port that the workload provider implements. The dashboard only ever talks to this
 * interface; today the one implementation is the live IOsense API.
 */
export interface ChamberDataSource {
  /** Short name for the header badge. */
  readonly label: string;
  /** Present when the source needs the user to sign in. */
  readonly auth?: {
    signIn(token: string): Promise<void>;
    signOut(): void;
    /** A token passed in the link (e.g. `#sso=…`), consumed once. */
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
}

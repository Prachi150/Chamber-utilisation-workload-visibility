/**
 * Domain model for chamber capacity & workload.
 *
 * These types are the contract between the data source (LG's IOsense) and
 * the dashboard. Timestamps are epoch
 * milliseconds so they are cheap to compare and serialise.
 */

export type EpochMs = number;

/** Free text from the source system, e.g. LG's "MP" / "Reliability". */
export type TestType = string;

/** Free text from the source system, e.g. "AC - Air Conditioner". */
export type ProductCategory = string;

/** Lifecycle status of a reliability test, derived relative to "now". */
/**
 * LG's test statuses: planned = "Not Started", running = "In Progress", "Downtime", "Cancelled", "Completed".
 * Cancelled tests are shown but never count as chamber use.
 */
export type TestStatus = "running" | "planned" | "completed" | "downtime" | "cancelled";

export type DowntimeReason = "maintenance" | "calibration" | "breakdown";

export interface Chamber {
  id: string;
  /** Display name, e.g. "Chamber 04". */
  name: string;
  /** Equipment class, e.g. "Environmental Chamber Test Machine". */
  model?: string;
  volumeM3?: number;
  /** Test types the chamber can run; absent when the source does not say. */
  supportedTestTypes?: TestType[];
  /** Chamber counts toward capacity only while in service. */
  inServiceFrom: EpochMs;
  inServiceTo?: EpochMs;
}

export interface TestRun {
  id: string;
  chamberId: string;
  testName: string;
  testType: TestType;
  productCategory: ProductCategory;
  partName: string;
  partNumber: string;
  supplier: string;
  quantity: number;
  quantityDestroyed?: number;
  inspector?: string;
  /** Reliability plan the test belongs to, when there is one. */
  planId?: string;
  plannedStart: EpochMs;
  plannedEnd: EpochMs;
  /** Present once the test has physically started. */
  actualStart?: EpochMs;
  /** Present once the test has physically ended. */
  actualEnd?: EpochMs;
  /** Current forecast end for a running test. */
  expectedEnd?: EpochMs;
  status: TestStatus;
}

export interface DowntimeEvent {
  id: string;
  chamberId: string;
  reason: DowntimeReason;
  start: EpochMs;
  end: EpochMs;
  /** True when the event is scheduled (future) rather than recorded. */
  scheduled: boolean;
  note?: string;
}

/**
 * Describes which time span the source can speak for. Periods outside the
 * coverage window are reported as "N/A" rather than 0%.
 */
export interface DataCoverage {
  /** Earliest timestamp with recorded history. */
  historyFrom: EpochMs;
  /** Latest timestamp the planning system has bookings for. */
  planningHorizon: EpochMs;
  /**
   * Per-chamber coverage, when it differs between chambers (e.g. a chamber that failed to
   * load). null = no data at all for that chamber, which then
   * shows "No data" instead of 0%. Chambers not listed use the window above.
   */
  byChamber?: Record<string, { historyFrom: EpochMs; planningHorizon: EpochMs } | null>;
}

export interface WorkloadDataset {
  /** The time the data was read as of ("now" for test statuses). */
  asOf: EpochMs;
  chambers: Chamber[];
  tests: TestRun[];
  downtime: DowntimeEvent[];
  coverage: DataCoverage;
  /** Gaps the user should know about (missing pages, failed chambers). */
  notices?: string[];
}

/** Hours a chamber reported running and stopped in one window (LG: LGEC/runTimeDownTime). */
export interface MachineTimeFigures {
  runHours: number;
  downHours: number;
}

export interface MachineTime {
  /** The exact window the figures cover: the selected date range. */
  window: { from: EpochMs; to: EpochMs };
  /** Per chamber id; null when the source has no figure for this window, absent while still loading. */
  byChamber: Record<string, MachineTimeFigures | null>;
  /** More chambers are still on their way. */
  loading?: boolean;
  /** Why figures are missing, in plain language. */
  note?: string;
}

/** A chamber's latest set and actual climate, as its controller last reported it. */
export interface ChamberReadings {
  actualTemp: number | null;
  setTemp: number | null;
  actualHumidity: number | null;
  setHumidity: number | null;
  /** When the newest of these readings was taken; old when the controller stopped reporting. */
  at: EpochMs | null;
  /** The Runtime signal (D20): true = switched on and running, false = switched off; null when it has none. */
  running: boolean | null;
  /** When the Runtime signal was last reported. */
  runningAt: EpochMs | null;
}

export interface LiveReadings {
  /** Per chamber id; null when the readings could not be loaded. */
  byChamber: Record<string, ChamberReadings | null>;
  note?: string;
}

export interface WorkloadQuery {
  from: EpochMs;
  to: EpochMs;
}

/**
 * How a chamber could take a pending test item, in LG's own ranking: "clubbing" = an identical
 * test is running there and the item can run alongside it; "idle" = the chamber is free now;
 * "busy" = it runs something else until `from`.
 */
export type SuggestionFit = "clubbing" | "idle" | "busy";

export interface ChamberSuggestion {
  chamberId: string;
  fit: SuggestionFit;
  /** LG's wording, e.g. "Identical test running – 146h 23m remaining". */
  reason: string;
  /** When the item could go in: now for clubbing and idle, when the chamber frees up for busy. */
  from: EpochMs;
  /** Clubbing: the identical test already running there, which the item can run alongside. */
  runningTest?: { name: string; endsAt?: EpochMs };
}

/** A not-started test item of an approved reliability test plan, with the chambers LG suggests for it. */
export interface PendingTestItem {
  id: string;
  name: string;
  type: TestType;
  productCategory: ProductCategory;
  condition?: string;
  specification?: string;
  sampleQuantity: number;
  plan: {
    id: string;
    name: string;
    partName: string;
    partNumber: string;
    supplier: string;
    createdAt: EpochMs;
  };
  /** In LG's order (clubbing, then idle, then busy), chambers on this dashboard only. */
  suggestions: ChamberSuggestion[];
}

export interface TestSuggestions {
  /** Plans created in this window. */
  window: WorkloadQuery;
  items: PendingTestItem[];
  /** When LG worked the suggestions out. */
  asOf: EpochMs;
  /** Why some plans are missing, in plain language. */
  note?: string;
}

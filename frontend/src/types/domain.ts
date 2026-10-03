/**
 * Domain model for chamber capacity & workload.
 *
 * These types are the contract between any data source (mock today, the
 * on-prem application APIs later) and the dashboard. Timestamps are epoch
 * milliseconds so they are cheap to compare and serialise.
 */

export type EpochMs = number;

export type TestType =
  | "High Temperature"
  | "Low Temperature"
  | "Damp Heat"
  | "Humidity Cycling"
  | "Thermal Cycling"
  | "Thermal Shock";

export type ProductCategory =
  | "Refrigerator"
  | "Washing Machine"
  | "Air Conditioner"
  | "Monitor / TV"
  | "Microwave Oven"
  | "Water Purifier";

/** Lifecycle status of a reliability test, derived relative to "now". */
export type TestStatus = "running" | "planned" | "completed";

export type DowntimeReason = "maintenance" | "calibration" | "breakdown";

export interface Chamber {
  id: string;
  /** Display name, e.g. "Chamber 04". */
  name: string;
  /** Equipment class, e.g. "Walk-in Temp/Humidity". */
  model: string;
  volumeM3: number;
  bay: string;
  /** Test types the chamber is technically able to run. */
  supportedTestTypes: TestType[];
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
}

export interface WorkloadDataset {
  /** Server time the snapshot represents. */
  asOf: EpochMs;
  chambers: Chamber[];
  tests: TestRun[];
  downtime: DowntimeEvent[];
  coverage: DataCoverage;
}

export interface WorkloadQuery {
  from: EpochMs;
  to: EpochMs;
}

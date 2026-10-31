import type { Chamber, TestRun, TestStatus } from "@/types/domain";
import type { ChamberDevice } from "./config";

/** A row of PUT /api/account/LGEC/testLogs/{page}/{limit}, as returned by IOsense. */
export interface RawTestLog {
  _id: string;
  devID: string;
  planId?: string | null;
  itemId?: string | null;
  productCategory?: string | null;
  testType?: string | null;
  partName?: string | null;
  supplierName?: string | null;
  partNumber?: string | null;
  testName?: string | null;
  inspector?: string | null;
  sampleQuantityTested?: number | string | null;
  sampleQuantityDestroyed?: number | string | null;
  /** ISO timestamps (UTC). */
  startDateTime?: string | null;
  endDateTime?: string | null;
  /** Hours. Often missing for Reliability-plan items. */
  plannedDuration?: number | string | null;
  /** "Not Started" | "In Progress" | "Completed" – not always kept up to date. */
  status?: string | null;
  createdAt?: string;
}

const HOUR = 3_600_000;

/* Tolerant readers: IOsense fields can be null, "", "N/A" or padded with whitespace/newlines. */
const str = (v: unknown) => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : v == null ? "" : String(v);
  return s === "N/A" || s === "None" || s === ":" ? "" : s;
};
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const epoch = (v: unknown) => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) && t > 1e11 ? t : null;
};

export function toChamber(device: ChamberDevice): Chamber {
  // Every chamber has the same device type, so it is not repeated as a model here.
  return { id: device.devID, name: device.name, inServiceFrom: Date.parse(device.addedOn) };
}

/**
 * Turns a test log into a TestRun, or null when it has no usable start time.
 *
 * Status rule – the same one LG's own web app applies:
 *   - "Completed" is trusted.
 *   - Otherwise the dates decide: ended before now → completed, spanning now → running,
 *     starting after now → planned.
 * The stored label often lags: Chamber 12 rows stored as "Not Started" are shown as
 * "Completed" on LG's chamber page, and the LG app writes "Completed" back when such a row
 * is saved (see iosense.md).
 */
export function toTestRun(raw: RawTestLog, now: number): TestRun | null {
  const start = epoch(raw.startDateTime);
  if (start == null) return null;
  const plannedHours = num(raw.plannedDuration);
  let end = epoch(raw.endDateTime);
  if (end == null || end < start) end = plannedHours != null ? start + plannedHours * HOUR : start;
  const plannedEnd = plannedHours != null && plannedHours > 0 ? start + plannedHours * HOUR : end;

  let status: TestStatus;
  if (str(raw.status) === "Completed") status = "completed";
  else if (end <= now) status = "completed";
  else if (start <= now) status = "running";
  else status = "planned";

  const run: TestRun = {
    id: raw._id,
    chamberId: raw.devID,
    testName: str(raw.testName) || "Untitled test",
    testType: str(raw.testType) || "Unspecified",
    productCategory: str(raw.productCategory) || "Unspecified",
    partName: str(raw.partName),
    partNumber: str(raw.partNumber),
    supplier: str(raw.supplierName),
    quantity: num(raw.sampleQuantityTested) ?? 0,
    quantityDestroyed: num(raw.sampleQuantityDestroyed) ?? undefined,
    inspector: str(raw.inspector) || undefined,
    planId: str(raw.planId) || undefined,
    plannedStart: start,
    plannedEnd,
    status,
  };
  if (status === "completed") {
    run.actualStart = start;
    run.actualEnd = end;
  } else if (status === "running") {
    run.actualStart = start;
    run.expectedEnd = end;
  }
  return run;
}

/** Converts rows and reports what the user should know about them. */
export function toTestRuns(rows: RawTestLog[], now: number) {
  const tests: TestRun[] = [];
  let skipped = 0;
  for (const row of rows) {
    const run = toTestRun(row, now);
    if (run) tests.push(run);
    else skipped++;
  }
  const notices: string[] = [];
  if (skipped) notices.push(`${skipped} test log${skipped === 1 ? " has" : "s have"} no start date and ${skipped === 1 ? "is" : "are"} not shown.`);
  return { tests, notices };
}

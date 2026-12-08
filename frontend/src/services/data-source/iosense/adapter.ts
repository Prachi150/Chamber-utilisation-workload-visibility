import type { Chamber, ChamberReadings, ChamberSuggestion, PendingTestItem, ResultReport, SuggestionFit, TestRun, TestStatus } from "@/types/domain";
import { RESULT_PLAN, type ChamberDevice } from "./config";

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

/** One sensor's latest reading from deviceData/lastDP: {time, value} or [] when it has none. */
export type RawReading = { time?: string; value?: unknown } | unknown[] | null | undefined;

/** Set and actual temperature and humidity (D0–D3), and when the newest of them was taken. */
export function toReadings(raw: Record<string, RawReading>): ChamberReadings {
  const point = (sensor: string) => {
    const r = raw[sensor];
    return r && !Array.isArray(r) ? { value: num(r.value), at: epoch(r.time) } : { value: null, at: null };
  };
  const [setTemp, actualTemp, setHumidity, actualHumidity] = ["D0", "D1", "D2", "D3"].map(point);
  const times = [setTemp, actualTemp, setHumidity, actualHumidity].map((p) => p.at).filter((t): t is number => t != null);
  return {
    setTemp: setTemp.value,
    actualTemp: actualTemp.value,
    setHumidity: setHumidity.value,
    actualHumidity: actualHumidity.value,
    at: times.length ? Math.max(...times) : null,
  };
}

export function toChamber(device: ChamberDevice): Chamber {
  // Every chamber has the same device type, so it is not repeated as a model here.
  return { id: device.devID, name: device.name, inServiceFrom: Date.parse(device.addedOn) };
}

/**
 * Turns a test log into a TestRun, or null when it has no usable start time.
 *
 * Status rule – the same one LG's own web app applies:
 *   - "Completed" and "Cancelled" are trusted; "Downtime" is trusted while the test is still on.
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

  // Stored "Completed" and "Cancelled" are final. "Downtime" holds while the test is still on;
  // otherwise the dates decide, as on LG's own pages. Any wording with "cancel" ("Canceled",
  // "Test Cancelled") counts as cancelled, so a cancelled test is never taken for a finished one.
  const stored = str(raw.status).toLowerCase();
  let status: TestStatus;
  if (stored === "completed") status = "completed";
  else if (stored.includes("cancel")) status = "cancelled";
  else if (end <= now) status = "completed";
  else if (/^down ?time/.test(stored) && start <= now) status = "downtime";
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
  } else if (status === "running" || status === "downtime") {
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

/** A chamber LG suggests for a test item (testplans → testItems[].suggestedChambers[]). */
export interface RawSuggestedChamber {
  devID?: string | null;
  devName?: string | null;
  /** "clubbing" | "idle" | "busy". */
  category?: string | null;
  reason?: string | null;
  /** ISO. When the item could go in. */
  startTime?: string | null;
  /** ISO. Busy chambers: when they free up. */
  availableAt?: string | null;
  remainingTimeMs?: number | null;
  runningTest?: { planId?: string | null; itemId?: string | null; testName?: string | null; endDateTime?: string | null } | null;
}

export interface RawTestItem {
  itemId?: string | null;
  itemName?: string | null;
  itemType?: string | null;
  condition?: string | null;
  specification?: string | null;
  sampleQuantity?: number | string | null;
  /** "Not Started" until the item is booked into a chamber. */
  status?: string | null;
  suggestedChambers?: RawSuggestedChamber[] | null;
}

/** A row of GET /api/account/LGEC/testplans. Approvers, requester and watchers are not read. */
export interface RawTestPlan {
  _id?: string;
  planId?: string | null;
  category?: string | null;
  categoryId?: string | null;
  testPlanName?: string | null;
  partName?: string | null;
  partNumber?: string | null;
  supplierName?: string | null;
  /** e.g. "Test Plan Approved", "Test Plan Under Approval :  RAC PL". */
  status?: string | null;
  createdAt?: string | null;
  testItems?: RawTestItem[] | null;
}

const FITS: readonly SuggestionFit[] = ["clubbing", "idle", "busy"];

function toSuggestion(raw: RawSuggestedChamber, now: number): ChamberSuggestion | null {
  const fit = str(raw.category).toLowerCase() as SuggestionFit;
  if (!raw.devID || !FITS.includes(fit)) return null;
  const from = epoch(raw.availableAt) ?? epoch(raw.startTime) ?? now;
  const running = raw.runningTest && str(raw.runningTest.testName);
  return {
    chamberId: raw.devID,
    fit,
    reason: str(raw.reason),
    from,
    ...(fit === "clubbing" && running ? { runningTest: { name: running, endsAt: epoch(raw.runningTest?.endDateTime) ?? undefined } } : {}),
  };
}

/**
 * The test items of approved plans that have not started, each with the suggested chambers that
 * are on the dashboard (LG also lists "Non_Chamber_Tests"), in LG's order. A plan awaiting
 * approval cannot be tested yet, so its items get no suggestions, although LG lists some.
 */
export function toPendingItems(plans: RawTestPlan[], chamberIds: ReadonlySet<string>, now: number): PendingTestItem[] {
  const items: PendingTestItem[] = [];
  for (const p of plans) {
    const createdAt = epoch(p.createdAt);
    const planId = str(p.planId);
    if (createdAt == null || !planId) continue;
    // "Test Plan Under Approval : RAC PL" and the like; "Test Plan Approved" and later stages go on.
    if (/under approval|awaiting|pending|reject/i.test(str(p.status))) continue;
    const plan = {
      id: planId,
      name: str(p.testPlanName) || planId,
      partName: str(p.partName),
      partNumber: str(p.partNumber),
      supplier: str(p.supplierName),
      createdAt,
    };
    for (const it of p.testItems ?? []) {
      if (str(it.status).toLowerCase() !== "not started" || !it.itemId) continue;
      items.push({
        id: it.itemId,
        name: str(it.itemName) || "Untitled test item",
        type: str(it.itemType) || "Unspecified",
        productCategory: str(p.category) || "Unspecified",
        condition: str(it.condition) || undefined,
        // Kept as written: specifications are multi-line.
        specification: typeof it.specification === "string" && it.specification.trim() ? it.specification.trim() : undefined,
        sampleQuantity: num(it.sampleQuantity) ?? 0,
        plan,
        suggestions: (it.suggestedChambers ?? [])
          .map((s) => toSuggestion(s, now))
          .filter((s): s is ChamberSuggestion => s != null && chamberIds.has(s.chamberId)),
      });
    }
  }
  return items;
}

/** A row of an IOsense table device (table/getRows3 with rawData). */
export interface RawTableRow {
  _id?: string;
  devID?: string;
  data?: Record<string, unknown> | null;
  createdAt?: string | null;
}

/**
 * The plan's result report: the newest Result_Plan row whose plan ID (D1) is exactly this one –
 * LG's search also returns IDs that merely contain it – when its D2 is a web address.
 */
export function toResultReport(rows: RawTableRow[], planId: string): ResultReport | null {
  const id = planId.trim();
  const mine = rows.filter((r) => str(r.data?.[RESULT_PLAN.planId]) === id);
  if (!mine.length) return null;
  const at = (r: RawTableRow) => epoch(r.createdAt) ?? -Infinity;
  const latest = mine.reduce((a, b) => (at(b) > at(a) ? b : a));
  const raw = latest.data?.[RESULT_PLAN.reportUrl];
  const url = typeof raw === "string" ? raw.trim() : "";
  return /^https?:\/\//i.test(url) ? { url, at: epoch(latest.createdAt) } : null;
}

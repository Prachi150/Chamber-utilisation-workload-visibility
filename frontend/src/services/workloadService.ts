import type { LiveReadings, MachineTime, ResultReport, TestSuggestions, WorkloadDataset, WorkloadQuery } from "@/types/domain";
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

/** The period's test runs (and the weeks ahead when it reaches today). */
export function fetchWorkload(period: Range, options: { asOf?: number; signal?: AbortSignal } = {}): Promise<WorkloadDataset> {
  const now = options.asOf ?? Date.now();
  return getDataSource().getWorkload(loadWindow(period, now), { asOf: now, signal: options.signal });
}

/**
 * Run/stop time per chamber for exactly the selected range, so it matches the source's own pages.
 * Chambers arrive one by one through `onProgress`. Failures other than sign-in become a note.
 */
export async function fetchMachineTime(
  period: Range,
  options: { asOf?: number; signal?: AbortSignal; onProgress?: (partial: MachineTime) => void } = {},
): Promise<MachineTime | undefined> {
  const window = { from: period.start, to: period.end };
  try {
    return await getDataSource().getMachineTime?.(window, options);
  } catch (e) {
    if (e instanceof AuthRequiredError || (e instanceof DOMException && e.name === "AbortError")) throw e;
    const reason = e instanceof Error ? e.message : String(e);
    return { window, byChamber: {}, note: `Runtime and downtime could not be loaded: ${reason}` };
  }
}

/** Each chamber's latest temperature and humidity. Failures other than sign-in become a note. */
export async function fetchReadings(options: { signal?: AbortSignal } = {}): Promise<LiveReadings | undefined> {
  try {
    return await getDataSource().getReadings?.(options);
  } catch (e) {
    if (e instanceof AuthRequiredError || (e instanceof DOMException && e.name === "AbortError")) throw e;
    return { byChamber: {}, note: `Temperature and humidity could not be loaded: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/**
 * Test items not started yet from plans created in the period, with suggested chambers.
 * Failures other than sign-in become a note.
 */
export async function fetchSuggestions(period: Range, options: { asOf?: number; signal?: AbortSignal } = {}): Promise<TestSuggestions | undefined> {
  const window = { from: period.start, to: period.end };
  try {
    return await getDataSource().getSuggestions?.(window, options);
  } catch (e) {
    if (e instanceof AuthRequiredError || (e instanceof DOMException && e.name === "AbortError")) throw e;
    return { window, items: [], asOf: options.asOf ?? Date.now(), note: e instanceof Error ? e.message : String(e) };
  }
}

/** A test plan's latest result report, or null when it has none (or the source keeps no reports). */
export async function fetchResultReport(planId: string, options: { signal?: AbortSignal } = {}): Promise<ResultReport | null> {
  return (await getDataSource().getResultReport?.(planId, options)) ?? null;
}

export { getDataSource };

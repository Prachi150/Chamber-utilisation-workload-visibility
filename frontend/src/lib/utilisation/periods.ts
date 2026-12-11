import {
  addDays,
  addHours,
  addMonths,
  addWeeks,
  addYears,
  format,
  getISOWeek,
  isSameYear,
  startOfDay,
  startOfHour,
  startOfMonth,
  startOfWeek,
  startOfYear,
} from "date-fns";

export type Granularity = "day" | "week" | "month";

/** Granularity sets the column size: Day → hours, Week → days, Month → weeks. */
export const RESOLUTION: Record<Granularity, "hour" | "day" | "week"> = {
  day: "hour",
  week: "day",
  month: "week",
};

/** Upper bound on columns per granularity (keeps the heatmap legible). */
export const MAX_BUCKETS: Record<Granularity, number> = { day: 72, week: 62, month: 60 };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK_OPTS = { weekStartsOn: 1 as const };

export interface Bucket {
  key: string;
  start: number;
  end: number;
  /** Short axis label, e.g. "Mon" / "14" / "Wk 40". */
  label: string;
  /** Secondary axis line, e.g. "28 Sep". */
  sublabel?: string;
  /** Full description for tooltips. */
  longLabel: string;
}

export interface Range {
  start: number;
  end: number;
}

/* ------------------------------------------------------------------ */
/* Presets                                                             */
/* ------------------------------------------------------------------ */

export type PresetId =
  | "today"
  | "yesterday"
  | "currentWeek"
  | "previousWeek"
  | "previous7Days"
  | "currentMonth"
  | "previousMonth"
  | "previous3Months"
  | "previous12Months"
  | "currentYear"
  | "previousYear";

export type RangeSelection = { kind: "preset"; preset: PresetId } | { kind: "custom"; start: number; end: number };

interface PresetDef {
  id: PresetId;
  label: string;
  /** Natural column size for this range. */
  granularity: Granularity;
  range: (now: number) => Range;
  /** Comparison window and its name. */
  previous: (r: Range) => Range;
  previousLabel: string;
}

const span = (start: Date, end: Date): Range => ({ start: start.getTime(), end: end.getTime() });
const shiftBy = (fn: (d: Date, n: number) => Date, n: number) => (r: Range) => span(fn(new Date(r.start), -n), new Date(r.start));
const sod = (now: number) => startOfDay(new Date(now));
const som = (now: number) => startOfMonth(new Date(now));

export const PRESETS: PresetDef[] = [
  { id: "today", label: "Today", granularity: "day", range: (n) => span(sod(n), addDays(sod(n), 1)), previous: shiftBy(addDays, 1), previousLabel: "Previous day" },
  { id: "yesterday", label: "Yesterday", granularity: "day", range: (n) => span(addDays(sod(n), -1), sod(n)), previous: shiftBy(addDays, 1), previousLabel: "Previous day" },
  {
    id: "currentWeek",
    label: "Current Week",
    granularity: "week",
    range: (n) => span(startOfWeek(n, WEEK_OPTS), addWeeks(startOfWeek(n, WEEK_OPTS), 1)),
    previous: shiftBy(addWeeks, 1),
    previousLabel: "Previous week",
  },
  {
    id: "previousWeek",
    label: "Previous Week",
    granularity: "week",
    range: (n) => span(addWeeks(startOfWeek(n, WEEK_OPTS), -1), startOfWeek(n, WEEK_OPTS)),
    previous: shiftBy(addWeeks, 1),
    previousLabel: "Previous week",
  },
  { id: "previous7Days", label: "Previous 7 Days", granularity: "week", range: (n) => span(addDays(sod(n), -7), sod(n)), previous: shiftBy(addDays, 7), previousLabel: "Prior 7 days" },
  { id: "currentMonth", label: "Current Month", granularity: "month", range: (n) => span(som(n), addMonths(som(n), 1)), previous: shiftBy(addMonths, 1), previousLabel: "Previous month" },
  { id: "previousMonth", label: "Previous Month", granularity: "month", range: (n) => span(addMonths(som(n), -1), som(n)), previous: shiftBy(addMonths, 1), previousLabel: "Previous month" },
  { id: "previous3Months", label: "Previous 3 Months", granularity: "month", range: (n) => span(addMonths(som(n), -3), som(n)), previous: shiftBy(addMonths, 3), previousLabel: "Prior 3 months" },
  { id: "previous12Months", label: "Previous 12 Months", granularity: "month", range: (n) => span(addMonths(som(n), -12), som(n)), previous: shiftBy(addMonths, 12), previousLabel: "Prior 12 months" },
  {
    id: "currentYear",
    label: "Current Year",
    granularity: "month",
    range: (n) => span(startOfYear(n), addYears(startOfYear(n), 1)),
    previous: shiftBy(addYears, 1),
    previousLabel: "Previous year",
  },
  {
    id: "previousYear",
    label: "Previous Year",
    granularity: "month",
    range: (n) => span(addYears(startOfYear(n), -1), startOfYear(n)),
    previous: shiftBy(addYears, 1),
    previousLabel: "Previous year",
  },
];

export const PRESET_BY_ID = Object.fromEntries(PRESETS.map((p) => [p.id, p])) as Record<PresetId, PresetDef>;

/** Range shown when a granularity is picked and the current range doesn't suit it. */
export const DEFAULT_PRESET: Record<Granularity, PresetId> = { day: "today", week: "currentWeek", month: "currentMonth" };

export const isPresetId = (v: string | null): v is PresetId => !!v && v in PRESET_BY_ID;

export function selectionRange(sel: RangeSelection, now: number): Range {
  return sel.kind === "preset" ? PRESET_BY_ID[sel.preset].range(now) : { start: sel.start, end: sel.end };
}

/* ------------------------------------------------------------------ */
/* Granularity fitting                                                 */
/* ------------------------------------------------------------------ */

/** Number of columns buildBuckets would produce, without building them. */
export function bucketCount(r: Range, g: Granularity): number {
  if (r.end <= r.start) return 0;
  if (g === "day") return Math.ceil((r.end - startOfHour(r.start).getTime()) / HOUR);
  if (g === "week") return Math.ceil((r.end - startOfDay(r.start).getTime()) / DAY);
  return Math.ceil((r.end - startOfWeek(r.start, WEEK_OPTS).getTime()) / (7 * DAY));
}

/** A granularity suits a range when it yields a readable number of columns. */
export function fits(r: Range, g: Granularity): boolean {
  const n = bucketCount(r, g);
  return n <= MAX_BUCKETS[g] && (n >= 2 || g === "day");
}

/** Keep the preferred granularity if it suits the range, else the finest that does. */
export function bestGranularity(r: Range, preferred?: Granularity): Granularity | null {
  if (preferred && fits(r, preferred)) return preferred;
  return (["day", "week", "month"] as const).find((g) => fits(r, g)) ?? null;
}

export function validateRange(r: Range): string | null {
  if (!Number.isFinite(r.start) || !Number.isFinite(r.end)) return "Enter a valid start and end.";
  if (r.end <= r.start) return "End must be after start.";
  if (r.end - r.start < HOUR) return "Range must be at least 1 hour.";
  if (!bestGranularity(r)) return "Range can be at most 14 months.";
  return null;
}

/* ------------------------------------------------------------------ */
/* Labels                                                              */
/* ------------------------------------------------------------------ */

/** "28 Sep – 04 Oct 2026", "Thu, 01 Oct 2026", or with times when not day-aligned. */
export function formatRange(r: Range): string {
  const s = new Date(r.start);
  const e = new Date(r.end);
  const dayAligned = startOfDay(s).getTime() === r.start && startOfDay(e).getTime() === r.end;
  if (dayAligned) {
    const last = new Date(r.end - 1);
    if (r.end - r.start === DAY) return format(s, "EEE, dd MMM yyyy");
    return isSameYear(s, last) ? `${format(s, "dd MMM")} – ${format(last, "dd MMM yyyy")}` : `${format(s, "dd MMM yyyy")} – ${format(last, "dd MMM yyyy")}`;
  }
  if (startOfDay(s).getTime() === startOfDay(e).getTime()) return `${format(s, "dd MMM yyyy, HH:mm")} – ${format(e, "HH:mm")}`;
  return isSameYear(s, e) ? `${format(s, "dd MMM, HH:mm")} – ${format(e, "dd MMM yyyy, HH:mm")}` : `${format(s, "dd MMM yyyy, HH:mm")} – ${format(e, "dd MMM yyyy, HH:mm")}`;
}

/* ------------------------------------------------------------------ */
/* Buckets & period                                                    */
/* ------------------------------------------------------------------ */

export function buildBuckets(r: Range, g: Granularity): Bucket[] {
  return buildBucketsBy(r, RESOLUTION[g]);
}

export type BucketUnit = "hour" | "day" | "week" | "month";

/** The range cut into hours, days, ISO weeks or calendar months (edge buckets cut to the range). */
export function buildBucketsBy(r: Range, res: BucketUnit): Bucket[] {
  const buckets: Bucket[] = [];
  let cursor = new Date(r.start);
  const multiDay = r.end - r.start > DAY + HOUR;
  while (cursor.getTime() < r.end) {
    let next: Date;
    if (res === "hour") {
      next = addHours(startOfHour(cursor), 1);
      buckets.push({
        key: `h-${cursor.getTime()}`,
        start: cursor.getTime(),
        end: Math.min(next.getTime(), r.end),
        label: format(cursor, "HH"),
        sublabel: multiDay && cursor.getHours() === 0 ? format(cursor, "dd MMM") : undefined,
        longLabel: `${format(cursor, "EEE dd MMM, HH:mm")}–${format(Math.min(next.getTime(), r.end), "HH:mm")}`,
      });
    } else if (res === "day") {
      next = addDays(startOfDay(cursor), 1);
      buckets.push({
        key: `d-${cursor.getTime()}`,
        start: cursor.getTime(),
        end: Math.min(next.getTime(), r.end),
        label: format(cursor, "EEE"),
        sublabel: format(cursor, "dd MMM"),
        longLabel: format(cursor, "EEEE, dd MMM yyyy"),
      });
    } else if (res === "month") {
      next = addMonths(startOfMonth(cursor), 1);
      const end = Math.min(next.getTime(), r.end);
      buckets.push({
        key: `m-${cursor.getTime()}`,
        start: cursor.getTime(),
        end,
        label: format(cursor, "MMM"),
        sublabel: format(cursor, "yyyy"),
        longLabel: format(cursor, "MMMM yyyy"),
      });
    } else {
      next = addWeeks(startOfWeek(cursor, WEEK_OPTS), 1);
      const end = Math.min(next.getTime(), r.end);
      const lastDay = new Date(end - 1);
      buckets.push({
        key: `w-${cursor.getTime()}`,
        start: cursor.getTime(),
        end,
        label: `Wk ${getISOWeek(cursor)}`,
        sublabel: `${format(cursor, "d MMM")}–${format(lastDay, "d MMM")}`,
        longLabel: `Week ${getISOWeek(cursor)} · ${format(cursor, "dd MMM")} – ${format(lastDay, "dd MMM yyyy")}`,
      });
    }
    cursor = next;
  }
  return buckets;
}

export interface Period extends Range {
  granularity: Granularity;
  selection: RangeSelection;
  /** "Current Week · 28 Sep – 04 Oct 2026" */
  label: string;
  /** "28 Sep – 04 Oct 2026" */
  rangeLabel: string;
  buckets: Bucket[];
  previous: Range;
  previousLabel: string;
}

export function buildPeriod(opts: { granularity: Granularity; selection: RangeSelection; now: number }): Period {
  const { granularity, selection, now } = opts;
  const range = selectionRange(selection, now);
  const rangeLabel = formatRange(range);
  if (selection.kind === "preset") {
    const def = PRESET_BY_ID[selection.preset];
    return {
      ...range,
      granularity,
      selection,
      label: `${def.label} · ${rangeLabel}`,
      rangeLabel,
      buckets: buildBuckets(range, granularity),
      previous: def.previous(range),
      previousLabel: def.previousLabel,
    };
  }
  const length = range.end - range.start;
  return {
    ...range,
    granularity,
    selection,
    label: rangeLabel,
    rangeLabel,
    buckets: buildBuckets(range, granularity),
    previous: { start: range.start - length, end: range.start },
    previousLabel: "Previous period",
  };
}

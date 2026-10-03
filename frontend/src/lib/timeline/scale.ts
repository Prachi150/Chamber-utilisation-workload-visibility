import {
  addDays,
  addHours,
  addMonths,
  addWeeks,
  addYears,
  format,
  getISOWeek,
  isWeekend,
  startOfDay,
  startOfHour,
  startOfMonth,
  startOfWeek,
  startOfYear,
} from "date-fns";
import type { Range } from "@/lib/utilisation/periods";

/** Gantt time scale: the width of one header column. */
export type TimeScale = "day" | "week" | "month";

export interface AxisCell {
  key: string;
  start: number;
  end: number;
  label: string;
  sublabel?: string;
  /** Shade weekends in the daily view. */
  muted?: boolean;
}

export interface TimeAxis {
  /** Upper header row (months, or years in the monthly view). */
  groups: AxisCell[];
  /** Lower header row – the gridlines. */
  columns: AxisCell[];
  /** Columns never get narrower than this; the chart scrolls instead. */
  minColWidth: number;
}

const DAY = 86_400_000;
const WEEK_OPTS = { weekStartsOn: 1 as const };

/** Scale that suits a range on first view; the user can change it. */
export function autoScale(r: Range): TimeScale {
  const days = (r.end - r.start) / DAY;
  if (days <= 21) return "day";
  if (days <= 150) return "week";
  return "month";
}

/** Split [start, end) at each step boundary produced by `next`. */
function slice(r: Range, first: (d: Date) => Date, next: (d: Date) => Date, make: (s: Date, e: number) => Omit<AxisCell, "key" | "start" | "end">): AxisCell[] {
  const out: AxisCell[] = [];
  let cursor = new Date(r.start);
  let boundary = next(first(cursor));
  while (cursor.getTime() < r.end) {
    const end = Math.min(boundary.getTime(), r.end);
    out.push({ key: `${cursor.getTime()}`, start: cursor.getTime(), end, ...make(cursor, end) });
    cursor = boundary;
    boundary = next(boundary);
  }
  return out;
}

const months = (r: Range) => slice(r, startOfMonth, (d) => addMonths(d, 1), (s) => ({ label: format(s, "MMMM yyyy") }));

export function buildAxis(r: Range, scale: TimeScale): TimeAxis {
  if (scale === "day") {
    // Very short ranges zoom to hours so the daily view stays readable.
    if (r.end - r.start <= 3 * DAY) {
      return {
        groups: slice(r, startOfDay, (d) => addDays(d, 1), (s) => ({ label: format(s, "EEE, dd MMM yyyy") })),
        columns: slice(r, startOfHour, (d) => addHours(d, 1), (s) => ({ label: format(s, "HH") })),
        minColWidth: 30,
      };
    }
    return {
      groups: months(r),
      columns: slice(r, startOfDay, (d) => addDays(d, 1), (s) => ({ label: format(s, "d"), sublabel: format(s, "EEEEE"), muted: isWeekend(s) })),
      minColWidth: 34,
    };
  }
  if (scale === "week") {
    return {
      groups: months(r),
      columns: slice(
        r,
        (d) => startOfWeek(d, WEEK_OPTS),
        (d) => addWeeks(d, 1),
        (s) => ({ label: `Week ${getISOWeek(s)}`, sublabel: format(s, "d MMM") }),
      ),
      minColWidth: 76,
    };
  }
  return {
    groups: slice(r, startOfYear, (d) => addYears(d, 1), (s) => ({ label: format(s, "yyyy") })),
    columns: slice(r, startOfMonth, (d) => addMonths(d, 1), (s) => ({ label: format(s, "MMM") })),
    minColWidth: 96,
  };
}

/* ------------------------------------------------------------------ */
/* Lane packing                                                        */
/* ------------------------------------------------------------------ */

export interface LaneItem {
  id: string;
  start: number;
  end: number;
}

/**
 * Greedy lane assignment so bars never cover each other. Each bar reserves
 * at least `minPx` on screen, so tiny neighbours stack instead of colliding.
 */
export function packLanes<T extends LaneItem>(items: T[], msPerPx: number, minPx = 6, gapPx = 2): { item: T; lane: number }[] {
  const laneEnds: number[] = [];
  return [...items]
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .map((item) => {
      const visualEnd = Math.max(item.end, item.start + minPx * msPerPx) + gapPx * msPerPx;
      let lane = laneEnds.findIndex((end) => end <= item.start);
      if (lane === -1) lane = laneEnds.push(0) - 1;
      laneEnds[lane] = visualEnd;
      return { item, lane };
    });
}

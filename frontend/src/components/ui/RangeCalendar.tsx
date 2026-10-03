"use client";

import { useState } from "react";
import { addDays, addMonths, format, isSameDay, isSameMonth, startOfMonth, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface Props {
  month: Date;
  onMonthChange: (month: Date) => void;
  start: Date | null;
  end: Date | null;
  /** True after the first click: hovering previews the range end. */
  selectingEnd: boolean;
  today: Date;
  onPick: (day: Date) => void;
}

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

/** Single-month range calendar (Monday first, matching the plant's ISO weeks). */
export function RangeCalendar({ month, onMonthChange, start, end, selectingEnd, today, onPick }: Props) {
  const [hover, setHover] = useState<Date | null>(null);
  const gridStart = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));

  const previewEnd = selectingEnd && hover && start ? hover : end;
  const [lo, hi] = start && previewEnd && previewEnd < start ? [previewEnd, start] : [start, previewEnd];
  const inRange = (d: Date) => !!lo && !!hi && d > lo && d < hi;
  const isEdge = (d: Date) => (lo && isSameDay(d, lo)) || (hi && isSameDay(d, hi));

  return (
    <div onMouseLeave={() => setHover(null)}>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink" aria-live="polite">
          {format(month, "MMM yyyy")}
        </span>
        <div className="flex gap-0.5">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => onMonthChange(addMonths(month, -1))}
            className="inline-flex size-7 items-center justify-center rounded text-ink-2 hover:bg-surface-2 hover:text-ink"
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => onMonthChange(addMonths(month, 1))}
            className="inline-flex size-7 items-center justify-center rounded text-ink-2 hover:bg-surface-2 hover:text-ink"
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
      <div role="grid" aria-label={format(month, "MMMM yyyy")} className="grid grid-cols-7 text-center">
        {WEEKDAYS.map((d, i) => (
          <span key={i} role="columnheader" className="py-1 text-[11px] font-medium text-ink-3">
            {d}
          </span>
        ))}
        {days.map((d) => {
          const outside = !isSameMonth(d, month);
          const edge = isEdge(d);
          const band = inRange(d);
          return (
            <div key={d.getTime()} className={`py-0.5 ${band ? "bg-brand-50" : ""} ${edge && lo && hi && !isSameDay(lo, hi) ? (isSameDay(d, lo) ? "rounded-l-full bg-brand-50" : "rounded-r-full bg-brand-50") : ""}`}>
              <button
                type="button"
                role="gridcell"
                aria-label={format(d, "EEEE, d MMMM yyyy")}
                aria-selected={!!edge}
                onClick={() => onPick(d)}
                onMouseEnter={() => setHover(d)}
                className={`mx-auto flex size-8 items-center justify-center rounded-full text-xs tabular outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                  edge
                    ? "bg-nav font-semibold text-white"
                    : `${outside ? "text-ink-3/60" : "text-ink"} hover:bg-brand-100 ${isSameDay(d, today) ? "font-semibold ring-1 ring-inset ring-brand-500" : ""}`
                }`}
              >
                {format(d, "d")}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

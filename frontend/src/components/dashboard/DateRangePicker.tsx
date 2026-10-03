"use client";

import { useEffect, useRef, useState } from "react";
import { addDays, format, startOfDay, startOfMonth } from "date-fns";
import { CalendarDays, ChevronDown } from "lucide-react";
import {
  bestGranularity,
  formatRange,
  PRESET_BY_ID,
  PRESETS,
  selectionRange,
  validateRange,
  type PresetId,
  type RangeSelection,
} from "@/lib/utilisation/periods";
import { RangeCalendar } from "@/components/ui/RangeCalendar";

interface Props {
  selection: RangeSelection;
  now: number;
  onApply: (selection: RangeSelection) => void;
}

interface Draft {
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}

const END_OF_DAY = "23:59";
const COLUMN_UNIT = { day: "hour", week: "day", month: "week" } as const;

const dateStr = (d: Date | number) => format(d, "yyyy-MM-dd");
const timeStr = (d: Date | number) => format(d, "HH:mm");
const parseLocal = (date: string, time: string) => (date && time ? new Date(`${date}T${time}`).getTime() : NaN);

/** An end at midnight is shown as 23:59 on the previous day, which reads naturally. */
function toDraft(start: number, end: number): Draft {
  const endAtMidnight = startOfDay(end).getTime() === end;
  return {
    startDate: dateStr(start),
    startTime: timeStr(start),
    endDate: dateStr(endAtMidnight ? addDays(end, -1) : end),
    endTime: endAtMidnight ? END_OF_DAY : timeStr(end),
  };
}

function fromDraft(d: Draft) {
  const start = parseLocal(d.startDate, d.startTime);
  const end = parseLocal(d.endDate, d.endTime) + (d.endTime === END_OF_DAY ? 60_000 : 0);
  return { start, end };
}

/**
 * Date & time range picker: one click on a preset applies it; a custom range
 * is two clicks on the calendar (or typed dates/times) and Apply.
 */
export function DateRangePicker({ selection, now, onApply }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => toDraft(selectionRange(selection, now).start, selectionRange(selection, now).end));
  const [active, setActive] = useState<PresetId | "custom">("custom");
  const [month, setMonth] = useState(() => startOfMonth(now));
  const [selectingEnd, setSelectingEnd] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  const current = selectionRange(selection, now);
  const presetLabel = selection.kind === "preset" ? PRESET_BY_ID[selection.preset].label : null;

  const openPicker = () => {
    setDraft(toDraft(current.start, current.end));
    setActive(selection.kind === "preset" ? selection.preset : "custom");
    setMonth(startOfMonth(current.start));
    setSelectingEnd(false);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => root.current && !root.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const range = fromDraft(draft);
  const error = validateRange(range);
  const columns = error ? null : bestGranularity(range);

  const edit = (patch: Partial<Draft>) => {
    setActive("custom");
    setDraft((d) => ({ ...d, ...patch }));
  };

  const pickDay = (day: Date) => {
    setActive("custom");
    if (!selectingEnd) {
      setDraft((d) => ({ ...d, startDate: dateStr(day), endDate: dateStr(day), startTime: "00:00", endTime: END_OF_DAY }));
      setSelectingEnd(true);
    } else {
      setDraft((d) => (dateStr(day) < d.startDate ? { ...d, startDate: dateStr(day), endDate: d.startDate } : { ...d, endDate: dateStr(day) }));
      setSelectingEnd(false);
    }
  };

  const applyPreset = (id: PresetId) => {
    onApply({ kind: "preset", preset: id });
    setOpen(false);
  };

  const applyCustom = () => {
    if (error) return;
    onApply({ kind: "custom", start: range.start, end: range.end });
    setOpen(false);
  };

  const calStart = draft.startDate ? new Date(`${draft.startDate}T00:00`) : null;
  const calEnd = draft.endDate ? new Date(`${draft.endDate}T00:00`) : null;

  return (
    <div ref={root} className="relative flex flex-col gap-1">
      <span className="text-[11px] font-medium uppercase tracking-wide text-ink-3">Date range</span>
      <button
        type="button"
        data-testid="period-label"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openPicker())}
        className={`flex h-8 min-w-72 items-center gap-2 rounded border bg-surface px-2.5 text-[13px] outline-none transition-colors hover:border-line-strong focus-visible:ring-2 focus-visible:ring-brand-100 ${
          open ? "border-brand-500" : "border-line"
        }`}
      >
        <CalendarDays size={15} className="shrink-0 text-ink-3" aria-hidden />
        {presetLabel && <span className="font-semibold text-ink">{presetLabel}</span>}
        {presetLabel && <span aria-hidden className="text-line-strong">·</span>}
        <span className={`tabular ${presetLabel ? "text-ink-2" : "font-medium text-ink"}`}>{formatRange(current)}</span>
        <ChevronDown size={14} aria-hidden className={`ml-auto shrink-0 text-ink-3 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Select date range"
          className="absolute left-0 top-[calc(100%+6px)] z-30 flex w-[600px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-[0_12px_32px_rgb(16_24_40/0.16)] sm:flex-row"
        >
          <ul role="listbox" aria-label="Presets" className="flex shrink-0 flex-row flex-wrap gap-0.5 border-b border-line p-2 sm:w-44 sm:flex-col sm:flex-nowrap sm:border-b-0 sm:border-r">
            <li>
              <button
                type="button"
                role="option"
                aria-selected={active === "custom"}
                onClick={() => setActive("custom")}
                className={`w-full rounded px-3 py-1.5 text-left text-[13px] ${active === "custom" ? "bg-brand-50 font-semibold text-brand-700" : "text-ink-2 hover:bg-surface-2 hover:text-ink"}`}
              >
                Custom
              </button>
            </li>
            {PRESETS.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active === p.id}
                  onClick={() => applyPreset(p.id)}
                  className={`w-full whitespace-nowrap rounded px-3 py-1.5 text-left text-[13px] ${active === p.id ? "bg-brand-50 font-semibold text-brand-700" : "text-ink-2 hover:bg-surface-2 hover:text-ink"}`}
                >
                  {p.label}
                </button>
              </li>
            ))}
          </ul>

          <div className="flex min-w-0 flex-1 flex-col p-4">
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
              <Field label="Start date" type="date" value={draft.startDate} onChange={(v) => edit({ startDate: v })} />
              <Field label="Start time" type="time" value={draft.startTime} onChange={(v) => edit({ startTime: v })} />
              <Field label="End date" type="date" value={draft.endDate} onChange={(v) => edit({ endDate: v })} />
              <Field label="End time" type="time" value={draft.endTime} onChange={(v) => edit({ endTime: v })} />
            </div>

            <div className="mt-3 border-t border-line pt-3">
              <RangeCalendar
                month={month}
                onMonthChange={setMonth}
                start={calStart}
                end={calEnd}
                selectingEnd={selectingEnd}
                today={new Date(now)}
                onPick={pickDay}
              />
            </div>

            <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
              <p className={`text-[11px] ${error ? "text-[#b42318]" : "text-ink-3"}`} role={error ? "alert" : undefined}>
                {error ?? (selectingEnd ? "Now pick the end date." : columns ? `Shown ${COLUMN_UNIT[columns]} by ${COLUMN_UNIT[columns]}.` : "")}
              </p>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="h-8 rounded border border-line bg-surface px-3.5 text-[13px] font-medium text-ink-2 hover:border-line-strong hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={applyCustom}
                  disabled={!!error}
                  className="h-8 rounded bg-nav px-4 text-[13px] font-semibold text-white hover:bg-nav-2 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Apply
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, type, value, onChange }: { label: string; type: "date" | "time"; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1 rounded-md border border-line px-2.5 pb-1.5 pt-1 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100">
      <span className="text-[11px] font-semibold text-ink-2">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="tabular w-full bg-transparent text-[13px] font-medium text-ink outline-none"
      />
    </label>
  );
}

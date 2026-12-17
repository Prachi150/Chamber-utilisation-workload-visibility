"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CalendarRange, Droplets, ExternalLink, Lightbulb, Loader2, Thermometer } from "lucide-react";
import type { ChamberReadings, DowntimeEvent, LiveReadings, MachineTime, MachineTimeFigures, TestRun } from "@/types/domain";
import type { ChamberRow } from "@/lib/utilisation/aggregate";
import { displaySpan, HOUR_MS, idleGaps, occupancySegments } from "@/lib/utilisation/intervals";
import type { Range } from "@/lib/utilisation/periods";
import { alignToColumns, buildAxis, packLanes, type TimeScale } from "@/lib/timeline/scale";
import { formatDateTime, formatDaysHours, formatDuration, formatHours, formatPct, formatReading } from "@/lib/format";
import { Card } from "@/components/ui/Card";
import { SegmentedControl } from "@/components/ui/Controls";
import { EmptyState } from "@/components/ui/EmptyState";
import { TooltipBody, useFloatingTooltip } from "@/components/ui/Tooltip";
import { heatBin, StatusChip } from "./visuals";
import { format } from "date-fns";
import { suggestionCount, type ChamberSuggestions } from "@/lib/suggestions";

interface Props {
  rows: ChamberRow[];
  range: Range;
  now: number;
  scale: TimeScale;
  onScaleChange: (scale: TimeScale) => void;
  onSelectTest: (testId: string) => void;
  onSelectChamber: (chamberId: string) => void;
  /** Tests and downtime for a chamber over any window – the timeline draws whole columns, slightly wider than the range. */
  itemsForWindow: (chamberId: string, w: Range) => { tests: TestRun[]; downtime: DowntimeEvent[] };
  /** Runtime/downtime each chamber reported for the selected range (IOsense); absent for sources without it. */
  machineTime?: MachineTime;
  /** Each chamber's latest temperature and humidity. */
  readings?: LiveReadings;
  /** A chamber's own IOsense page (opened in a new tab from the ↗ by its name). */
  chamberUrl?: (chamberId: string) => string | null;
  busy?: boolean;
  /** Pending test items LG suggests per chamber; absent until loaded. */
  suggestions?: Record<string, ChamberSuggestions>;
  /** Opens the suggestions panel on a chamber (the bulb by its name). */
  onSuggest?: (chamberId: string) => void;
  /** A chamber's utilisation over a window, or null without data: shown per month in the Monthly view. */
  utilisationFor?: (chamberId: string, w: Range) => { utilisation: number | null; occupiedHours: number; capacityHours: number } | null;
  /** Controls at the start of the timeline's heading (the dashboard's chamber and test filters). */
  toolbar?: ReactNode;
}

const LABEL_W = 236;
const LANE_H = 38;
const BAR_H = 30;
const ROW_PAD = 8;
/** Chamber labels need this much height once they carry the runtime/downtime line. */
const LABEL_MIN_H = 82;
/** Rows show at most this many lanes of overlapping tests until expanded, so long ranges stay compact. */
const MAX_LANES = 4;
/** The Monthly view's strip of monthly utilisation above each chamber's tests. */
const MONTH_STRIP_H = 22;
/** Heat swatches for the strip's key (as heatBin colours them). */
const HEAT_SWATCH = ["bg-heat-0", "bg-heat-1", "bg-heat-2", "bg-heat-3", "bg-heat-4", "bg-heat-5"];
const TOGGLE_H = 26;
/** The temperature/humidity line under the runtime line. */
const READINGS_H = 18;

/** Gaps shorter than this between tests are changeovers, not idle time. */
const IDLE_MIN_MS = HOUR_MS;
/** Idle stretches narrower than this on screen are left out. */
const IDLE_MIN_PX = 4;

/** Bar palette per LG status: not started graphite, in progress yellow, downtime orange, cancelled red, completed emerald. */
const BAR: Record<TestRun["status"] | "downtime", { bar: string; accent: string; text: string; label: string }> = {
  planned: { bar: "bg-white ring-[#cad5e2]", accent: "bg-[#7b8494]", text: "text-[#45556c]", label: "Not Started" },
  running: { bar: "bg-[#fefce8] ring-[#fde047]", accent: "bg-[#eab308]", text: "text-[#854d0e]", label: "In Progress" },
  cancelled: { bar: "bg-[#fef2f2] ring-[#ffc9c9]", accent: "bg-[#dc2626]", text: "text-[#c10007]", label: "Cancelled" },
  completed: { bar: "bg-[#ecfdf5] ring-[#a4f4cf]", accent: "bg-[#12a37a]", text: "text-[#007a55]", label: "Completed" },
  downtime: { bar: "bg-[#fff7ed] ring-[#fed7aa]", accent: "bg-[#ea580c]", text: "text-[#c2410c]", label: "Downtime" },
};
/** Idle: solid slate, darker than Not Started's white, so the two never read alike. */
const IDLE = { bar: "bg-[#e2e8f0] ring-[#94a3b8]", accent: "bg-[#334155]", text: "text-[#334155]", label: "Idle" };

type BarItem =
  | { kind: "test"; id: string; start: number; end: number; test: TestRun }
  | { kind: "downtime"; id: string; start: number; end: number; event: DowntimeEvent }
  | { kind: "idle"; id: string; start: number; end: number };

const SCALE_OPTIONS: { value: TimeScale; label: string }[] = [
  { value: "day", label: "Daily" },
  { value: "week", label: "Weekly" },
  { value: "month", label: "Monthly" },
];

export function ChamberGantt({ rows, range, now, scale, onScaleChange, onSelectTest, onSelectChamber, itemsForWindow, machineTime, readings, chamberUrl, busy, suggestions, onSuggest, utilisationFor, toolbar }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState(0);
  const tip = useFloatingTooltip();
  const isEmpty = rows.length === 0;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // The chamber under the pointer: its whole band (name and tests) is highlighted.
  const [active, setActive] = useState<string | null>(null);
  const toggle = useCallback(
    (id: string) =>
      setExpanded((prev) => {
        const next = new Set(prev);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    [],
  );

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setViewport(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [isEmpty]);

  // Draw whole columns (whole weeks / months) so edge columns are never cut-off slivers.
  const view = useMemo(() => alignToColumns(range, scale), [range, scale]);
  const axis = useMemo(() => buildAxis(view, scale), [view, scale]);
  // Monthly utilisation only says something when the range spans more than one month.
  const showMonthly = scale === "month" && axis.columns.length > 1;
  // Idle bars only in the Daily view; across weeks and months they crowd out the tests.
  const showIdle = scale === "day";
  const span = view.end - view.start;
  // Columns keep a readable minimum width so every date is labelled; wider charts scroll sideways.
  const trackW = Math.max(0, viewport - LABEL_W);
  const width = Math.max(trackW, axis.columns.length * axis.minColWidth, 320);
  const scrollsSideways = trackW > 0 && width > trackW + 1;
  const x = (t: number) => ((Math.min(Math.max(t, view.start), view.end) - view.start) / span) * width;
  const msPerPx = span / width;
  const nowX = now >= view.start && now <= view.end ? x(now) : null;

  /** Header, chart and the bottom scrollbar always share one horizontal position. */
  const syncFrom = (src: HTMLDivElement) => {
    const left = src.scrollLeft;
    for (const el of [head.current, track.current, bar.current]) if (el && el !== src && Math.abs(el.scrollLeft - left) > 0.5) el.scrollLeft = left;
  };

  // Open each new view scrolled so "now" sits a third of the way in.
  const positioned = useRef("");
  useEffect(() => {
    const el = track.current;
    const key = `${view.start}-${view.end}-${scale}`;
    if (!el || trackW === 0 || positioned.current === key) return;
    positioned.current = key;
    el.scrollLeft = scrollsSideways && nowX != null ? Math.max(0, nowX - trackW / 3) : 0;
    syncFrom(el);
  });

  const laidOut = useMemo(
    () =>
      rows.map(({ chamber, stats }) => {
        // Bars cover the whole visible window, so the edge days show their real workload too.
        const visible = itemsForWindow(chamber.id, view);
        // Idle: time already past when the chamber held no test and was not down. Cancelled tests never held it.
        const busy = [...visible.tests.flatMap((t) => occupancySegments(t, now)), ...visible.downtime];
        const idle = showIdle && stats.hasData
          ? idleGaps(busy, view.start, Math.min(now, view.end), IDLE_MIN_MS).filter((g) => g.end - g.start >= IDLE_MIN_PX * msPerPx)
          : [];
        const items: BarItem[] = [
          ...visible.tests.map((test) => ({ kind: "test" as const, id: test.id, test, ...displaySpan(test) })),
          ...visible.downtime.map((event) => ({ kind: "downtime" as const, id: event.id, event, start: event.start, end: event.end })),
          ...idle.map((g) => ({ kind: "idle" as const, id: `idle-${g.start}`, start: g.start, end: g.end })),
        ];
        const packed = packLanes(items, msPerPx, 6, 2);
        const laneCount = Math.max(1, ...packed.map((l) => l.lane + 1));
        const collapsible = laneCount > MAX_LANES;
        const open = expanded.has(chamber.id);
        const shownLanes = collapsible && !open ? MAX_LANES : laneCount;
        const lanes = packed.filter((l) => l.lane < shownLanes);
        const hidden = packed.filter((l) => l.lane >= shownLanes && l.item.kind !== "idle").length;
        const labelH = (machineTime ? LABEL_MIN_H : 0) + (readings ? READINGS_H : 0) + (collapsible ? TOGGLE_H : 0);
        // Monthly view across several months: each month's utilisation in a strip above the bars.
        const months =
          showMonthly && utilisationFor
            ? axis.columns.map((c) => ({ key: c.key, start: c.start, end: c.end, figures: utilisationFor(chamber.id, { start: c.start, end: c.end }) }))
            : [];
        const strip = months.length ? MONTH_STRIP_H : 0;
        const height = Math.max(strip + shownLanes * LANE_H + ROW_PAD * 2, labelH);
        return { chamber, stats, lanes, height, collapsible, open, hidden, months, strip };
      }),
    [rows, msPerPx, itemsForWindow, view, machineTime, readings, expanded, showMonthly, showIdle, utilisationFor, axis, now],
  );

  const anyBars = laidOut.some((r) => r.lanes.length > 0);
  // Each chamber is a band across the name column and the chart: alternate shades, a firm line between them.
  const tops = laidOut.map((_, i) => laidOut.slice(0, i).reduce((sum, r) => sum + r.height, 0));
  const hoverBand = (id: string) => ({
    "data-active": active === id || undefined,
    onMouseEnter: () => setActive(id),
    onMouseLeave: () => setActive((cur) => (cur === id ? null : cur)),
  });
  // Runtime/downtime is slow in IOsense; say how far it has got for the chambers on screen.
  const runDownDone = machineTime?.loading ? rows.filter((r) => r.chamber.id in machineTime.byChamber).length : null;

  return (
    <Card
      id="test-timeline"
      label="Test plan timeline"
      busy={busy}
      // The filters' lists open over the timeline, so the card does not clip; its body does.
      clip={false}
      toolbar={toolbar}
      actions={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {/* The key: one row; two short rows once Monthly utilisation joins it, so it stays on the filters' line. */}
          <div
            className={
              showMonthly && utilisationFor
                ? "grid grid-flow-col grid-rows-2 items-center gap-x-3 gap-y-0.5"
                : "flex flex-wrap items-center gap-x-2.5 gap-y-1"
            }
          >
            {(["planned", "running", "downtime", "cancelled", "completed"] as const).map((k) => (
              <span key={k} className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] leading-[14px] text-ink-2">
                <span aria-hidden className={`relative inline-block h-2.5 w-4 overflow-hidden rounded-[3px] ring-1 ring-inset ${BAR[k].bar}`}>
                  <span className={`absolute inset-y-0 left-0 w-[3px] ${BAR[k].accent}`} />
                </span>
                {BAR[k].label}
              </span>
            ))}
            {showIdle && (
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] leading-[14px] text-ink-2" title="Time already past when the chamber held no test">
                <span aria-hidden className={`relative inline-block h-2.5 w-4 overflow-hidden rounded-[3px] ring-1 ring-inset ${IDLE.bar}`}>
                  <span className={`absolute inset-y-0 left-0 w-[3px] ${IDLE.accent}`} />
                </span>
                {IDLE.label}
              </span>
            )}
            {showMonthly && utilisationFor && (
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] leading-[14px] text-ink-2" title="Each chamber's utilisation month by month, above its tests">
                <span aria-hidden className="flex overflow-hidden rounded-[3px] ring-1 ring-inset ring-line">
                  {[1, 3, 5].map((b) => (
                    <span key={b} className={`h-2.5 w-1.5 ${HEAT_SWATCH[b]}`} />
                  ))}
                </span>
                Monthly utilisation
              </span>
            )}
          </div>
          <SegmentedControl label="Time scale" hideLabel value={scale} options={SCALE_OPTIONS} onChange={onScaleChange} />
        </div>
      }
    >
      {isEmpty ? (
        <EmptyState icon={<CalendarRange size={18} />} title="No chambers to show" description="No chambers match the current filters." />
      ) : (
        <div ref={container} className="relative isolate overflow-clip rounded-b-2xl">
          {/* Header: pinned to the top of the window while the page scrolls; follows the chart sideways. */}
          <div className="sticky top-0 z-20 flex border-b border-line-strong bg-surface-2 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
            <div className="flex shrink-0 flex-col items-start justify-end gap-1 border-r border-line px-4 pb-2" style={{ width: LABEL_W }}>
              {runDownDone != null && (
                <span role="status" className="inline-flex items-center gap-1 whitespace-nowrap text-[10px] leading-3 text-ink-3">
                  <Loader2 size={11} aria-hidden className="animate-spin" />
                  Runtime &amp; downtime · {runDownDone} of {rows.length}
                </span>
              )}
              <span className="text-[11px] font-semibold text-ink-2">Chamber</span>
            </div>
            <div ref={head} className="min-w-0 flex-1 overflow-hidden" data-testid="gantt-header">
              <div className="relative" style={{ width }}>
                <div className="relative h-6 border-b border-line">
                  {axis.groups.map((g) => {
                    const w = x(g.end) - x(g.start);
                    // Narrow edge slices (e.g. 2 days of June) get a short name, or none.
                    const text = w >= 110 ? g.label : w >= 36 ? (g.sublabel ?? g.label) : "";
                    return (
                      <div key={g.key} title={g.label} className="absolute top-0 flex h-full items-center justify-center border-l border-line text-[11px] font-medium text-ink-2 first:border-l-0" style={{ left: x(g.start), width: w }}>
                        <span className="truncate px-2">{text}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="relative h-9">
                  {axis.columns.map((c) => (
                    <div
                      key={c.key}
                      className={`absolute top-0 flex h-full flex-col items-center justify-center border-l border-line leading-tight first:border-l-0 ${c.muted ? "bg-surface-2" : ""}`}
                      style={{ left: x(c.start), width: x(c.end) - x(c.start) }}
                      title={formatDateTime(c.start, now)}
                    >
                      <span className="whitespace-nowrap text-[11px] font-medium text-ink-2">{c.label}</span>
                      {c.sublabel && <span className="truncate text-[10px] text-ink-3">{c.sublabel}</span>}
                    </div>
                  ))}
                  {nowX != null && (
                    <span aria-hidden className="absolute bottom-0 size-0 -translate-x-1/2 border-x-[5px] border-t-[6px] border-x-transparent border-t-ink-3" style={{ left: nowX }} />
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Body: fixed chamber column + a chart that scrolls sideways (its own scrollbar is the pinned one below). */}
          <div className="flex">
            <div className="shrink-0 border-r border-line-strong bg-surface-2" style={{ width: LABEL_W }}>
              {laidOut.map(({ chamber, stats, height, collapsible, open, hidden }, i) => {
                return (
                  <div
                    key={chamber.id}
                    {...hoverBand(chamber.id)}
                    data-testid={`gantt-row-${chamber.id}`}
                    className={`group relative flex flex-col border-b border-line-strong ${active === chamber.id ? "bg-brand-50" : i % 2 ? "bg-[#eef1f5]" : "bg-[#f8fafc]"}`}
                    style={{ height }}
                  >
                    {/* The whole label opens the chamber's panel; the ↗ link and the toggle sit above it. */}
                    <button
                      type="button"
                      aria-label={`${chamber.name}: workload for this range`}
                      onClick={() => onSelectChamber(chamber.id)}
                      className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40"
                    />
                    <div className="pointer-events-none relative flex min-h-0 flex-1 flex-col justify-center gap-1.5 px-4 py-2">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="text-[13px] font-semibold text-ink group-hover:text-brand-700">{chamber.name}</span>
                          {chamberUrl?.(chamber.id) && (
                            <a
                              href={chamberUrl(chamber.id)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open ${chamber.name}`}
                              title={`Open ${chamber.name}`}
                              data-testid={`chamber-page-${chamber.id}`}
                              className="pointer-events-auto inline-flex size-5 items-center justify-center rounded text-ink-3 outline-none hover:bg-brand-100 hover:text-brand-700 focus-visible:ring-2 focus-visible:ring-brand-500/40"
                            >
                              <ExternalLink size={13} aria-hidden />
                            </a>
                          )}
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          {onSuggest && <SuggestBulb id={chamber.id} name={chamber.name} c={suggestions?.[chamber.id]} loaded={suggestions != null} onClick={() => onSuggest(chamber.id)} />}
                          {stats.hasData && <span className="tabular text-[12px] font-semibold text-ink-2">{formatPct(stats.utilisation, 0)}</span>}
                        </span>
                      </span>
                      {stats.hasData ? (
                        <span className="flex items-center gap-2">
                          <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-idle">
                            <span className="block h-full rounded-full bg-occupied" style={{ width: `${Math.min(100, stats.utilisation ?? 0)}%` }} />
                          </span>
                          <span className="tabular whitespace-nowrap text-[11px] text-ink-3">
                            {formatHours(stats.occupiedHours, "")} / {formatHours(stats.capacityHours)}
                          </span>
                        </span>
                      ) : (
                        <span className="text-[11px] text-ink-3">{range.end <= chamber.inServiceFrom ? "Not in service yet" : "No data for this range"}</span>
                      )}
                      {machineTime && <MachineTimeLine figures={machineTime.byChamber[chamber.id]} loading={machineTime.loading} />}
                      {readings && <ReadingsLine readings={readings.byChamber[chamber.id]} now={now} />}
                    </div>
                    {collapsible && (
                      <button
                        type="button"
                        onClick={() => toggle(chamber.id)}
                        aria-expanded={open}
                        className="relative mx-4 mb-2 h-5 self-start rounded px-1.5 text-[11px] font-semibold text-brand-600 outline-none hover:bg-brand-100 focus-visible:ring-2 focus-visible:ring-brand-500/40"
                      >
                        {open ? "Show less" : `+${hidden} more tests`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div ref={track} onScroll={(e) => syncFrom(e.currentTarget)} className="no-scrollbar min-w-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-none" data-testid="gantt-scroller">
              <div className="relative" style={{ width }}>
                {/* Gridlines, weekend shading and the "now" line sit behind the bars. */}
                <div aria-hidden className="pointer-events-none absolute inset-0">
                  {laidOut.map(({ chamber }, i) =>
                    active === chamber.id || i % 2 === 1 ? (
                      <div key={chamber.id} className={`absolute inset-x-0 ${active === chamber.id ? "bg-brand-50" : "bg-[#f1f5f9]"}`} style={{ top: tops[i], height: laidOut[i].height }} />
                    ) : null,
                  )}
                </div>
                <div aria-hidden className="pointer-events-none absolute inset-0">
                  {axis.columns.map((c) => (
                    <div key={c.key} className={`absolute inset-y-0 border-l border-line/70 first:border-l-0 ${c.muted ? "bg-surface-2/70" : ""}`} style={{ left: x(c.start), width: x(c.end) - x(c.start) }} />
                  ))}
                  {nowX != null && <div className="absolute inset-y-0 z-10 border-l border-dashed border-ink-3" style={{ left: nowX }} />}
                </div>

                {laidOut.map(({ chamber, stats, lanes, height, months, strip }) => {
                  return (
                    <div key={chamber.id} {...hoverBand(chamber.id)} data-testid={`gantt-track-${chamber.id}`} className={`relative overflow-clip border-b border-line-strong ${stats.hasData ? "" : "hatch-na"}`} style={{ height }}>
                      {months.map((m) => {
                        const u = m.figures?.utilisation ?? null;
                        const bin = u != null ? heatBin(u) : null;
                        const label = `${chamber.name} · ${format(m.start, "MMM yyyy")}: ${u != null ? `${Math.round(u)}% utilised (${Math.round(m.figures!.occupiedHours)} / ${Math.round(m.figures!.capacityHours)} h)` : "no data"}`;
                        return (
                          <div key={m.key} className="absolute flex justify-center" style={{ left: x(m.start), width: x(m.end) - x(m.start), top: 4 }}>
                            <span
                              data-testid="month-utilisation"
                              title={label}
                              aria-label={label}
                              className={`tabular inline-flex h-4 min-w-10 items-center justify-center rounded px-1.5 text-[10.5px] font-semibold ${bin ? `${bin.bg} ${bin.text}` : "bg-surface-2 text-ink-3"}`}
                            >
                              {u != null ? `${Math.round(u)}%` : "—"}
                            </span>
                          </div>
                        );
                      })}
                      {lanes.length === 0 && stats.hasData && (
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-ink-3">No tests in this range</span>
                      )}
                      {lanes.map(({ item, lane }) => {
                        const left = x(item.start);
                        const w = Math.max(6, x(item.end) - left);
                        const top = ROW_PAD + strip + lane * LANE_H + (LANE_H - BAR_H) / 2;
                        const clippedL = item.start < view.start;
                        const clippedR = item.end > view.end;
                        const radius = `${clippedL ? "rounded-l-none" : "rounded-l-md"} ${clippedR ? "rounded-r-none" : "rounded-r-md"}`;

                        if (item.kind === "idle") {
                          const hours = (item.end - item.start) / HOUR_MS;
                          const until = item.end >= now ? "now" : formatDateTime(item.end, now);
                          const tooltip = (
                            <TooltipBody
                              title="Idle"
                              subtitle={`${chamber.name} · no test in the chamber`}
                              rows={[
                                { label: "From", value: formatDateTime(item.start, now) },
                                { label: "To", value: item.end >= now ? "Now" : formatDateTime(item.end, now) },
                                { label: "Idle for", value: formatDuration(hours) },
                              ]}
                            />
                          );
                          return (
                            <div
                              key={item.id}
                              role="img"
                              data-testid="idle-gap"
                              aria-label={`${chamber.name}: idle ${formatDuration(hours)}, ${formatDateTime(item.start, now)} to ${until}`}
                              onMouseMove={(ev) => tip.showAtPointer(ev, tooltip)}
                              onMouseLeave={tip.hide}
                              className={`absolute flex items-center overflow-hidden text-left text-[12px] font-semibold ring-1 ring-inset ${radius} ${IDLE.bar} ${IDLE.text}`}
                              style={{ left, width: w, top, height: BAR_H }}
                            >
                              {!clippedL && <span aria-hidden className={`absolute inset-y-0 left-0 w-[3px] ${IDLE.accent}`} />}
                              {w > 44 && <span className="relative truncate pl-3 pr-2">Idle · {formatDuration(hours)}</span>}
                            </div>
                          );
                        }

                        if (item.kind === "downtime") {
                          const e = item.event;
                          const label = e.reason === "breakdown" ? "Breakdown" : e.reason === "calibration" ? "Calibration" : "Maintenance";
                          const tooltip = (
                            <TooltipBody
                              title={`${label}${e.note ? ` – ${e.note}` : ""}`}
                              subtitle={`${chamber.name}${e.scheduled ? " · scheduled" : ""}`}
                              rows={[
                                { label: "From", value: formatDateTime(e.start, now) },
                                { label: "To", value: formatDateTime(e.end, now) },
                                { label: "Duration", value: formatDuration((e.end - e.start) / HOUR_MS) },
                              ]}
                            />
                          );
                          return (
                            <button
                              key={item.id}
                              type="button"
                              aria-label={`${chamber.name}: ${label}, ${formatDateTime(e.start, now)} to ${formatDateTime(e.end, now)}`}
                              onClick={() => onSelectChamber(chamber.id)}
                              onMouseMove={(ev) => tip.showAtPointer(ev, tooltip)}
                              onMouseLeave={tip.hide}
                              onFocus={(ev) => tip.showAtElement(ev.currentTarget, tooltip)}
                              onBlur={tip.hide}
                              className={`hatch-planned absolute flex items-center overflow-hidden text-left text-[12px] font-semibold shadow-[0_1px_2px_rgb(15_23_42/0.06)] ring-1 ring-inset outline-none hover:brightness-95 focus-visible:ring-2 focus-visible:ring-brand-500/40 ${radius} ${BAR.downtime.bar} ${BAR.downtime.text}`}
                              style={{ left, width: w, top, height: BAR_H }}
                            >
                              {!clippedL && <span aria-hidden className={`absolute inset-y-0 left-0 w-[3px] ${BAR.downtime.accent}`} />}
                              {w > 56 && <span className="relative truncate pl-3 pr-2">{label}</span>}
                            </button>
                          );
                        }

                        const t = item.test;
                        const style = BAR[t.status];
                        // Elapsed part of a running test, measured on screen so it always ends at the "now" line.
                        const progressPx = t.status === "running" ? Math.min(w, Math.max(0, x(now) - left)) : 0;
                        const tooltip = (
                          <TooltipBody
                            title={t.testName}
                            subtitle={chamber.name}
                            rows={[
                              { label: "Status", value: <StatusChip status={t.status} /> },
                              { label: "Part", value: `${t.partName} (${t.partNumber})` },
                              { label: "Category", value: t.productCategory },
                              { label: t.actualStart ? "Started" : "Planned start", value: formatDateTime(item.start, now) },
                              { label: t.status === "completed" ? "Ended" : "Expected end", value: formatDateTime(item.end, now) },
                              { label: "Duration", value: formatDuration((item.end - item.start) / HOUR_MS) },
                            ]}
                          />
                        );
                        return (
                          <button
                            key={item.id}
                            type="button"
                            data-testid={`gantt-bar-${t.id}`}
                            aria-label={`${t.testName}, ${chamber.name}, ${style.label}, ${formatDateTime(item.start, now)} to ${formatDateTime(item.end, now)}`}
                            onClick={() => {
                              tip.hide();
                              onSelectTest(t.id);
                            }}
                            onMouseMove={(ev) => tip.showAtPointer(ev, tooltip)}
                            onMouseLeave={tip.hide}
                            onFocus={(ev) => tip.showAtElement(ev.currentTarget, tooltip)}
                            onBlur={tip.hide}
                            className={`absolute flex items-center overflow-hidden text-left text-[12px] font-semibold shadow-[0_1px_2px_rgb(15_23_42/0.06)] ring-1 ring-inset outline-none transition-[filter] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-brand-500/40 ${radius} ${style.bar} ${style.text}`}
                            style={{ left, width: w, top, height: BAR_H }}
                          >
                            {progressPx > 0 && <span aria-hidden className="absolute inset-y-0 left-0 bg-[#fef08a]" style={{ width: progressPx }} />}
                            {!clippedL && <span aria-hidden className={`absolute inset-y-0 left-0 w-[3px] ${style.accent}`} />}
                            {w > 44 && <span className="relative truncate pl-3 pr-2">{t.testName}</span>}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Sideways scrollbar pinned to the bottom of the window – always reachable, only when the chart is wider than the card. */}
          {scrollsSideways && (
            <div className="sticky bottom-0 z-20 flex border-t border-line bg-surface">
              <div className="shrink-0 border-r border-line-strong bg-surface-2" style={{ width: LABEL_W }} />
              <div ref={bar} onScroll={(e) => syncFrom(e.currentTarget)} className="scroll-thin min-w-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-none" data-testid="gantt-hscroll">
                <div style={{ width, height: 1 }} />
              </div>
            </div>
          )}

          {!anyBars && (
            <div className="pointer-events-none absolute inset-x-0 top-24 flex justify-center">
              <span className="rounded bg-surface px-3 py-1.5 text-xs text-ink-3 shadow-sm ring-1 ring-line">No tests scheduled in this range</span>
            </div>
          )}
        </div>
      )}
      {tip.node}
    </Card>
  );
}

/** The bulb by a chamber's name: how many pending items could go in now; it glows when one can club with a running test. */
function SuggestBulb({ id, name, c, loaded, onClick }: { id: string; name: string; c: ChamberSuggestions | undefined; loaded: boolean; onClick: () => void }) {
  const n = suggestionCount(c);
  const join = (c?.join.length ?? 0) > 0;
  const label = !loaded ? `Suggested tests for ${name} (loading)` : n ? `${n} suggested test${n === 1 ? "" : "s"} for ${name}` : `No suggested tests for ${name}`;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      data-testid={`suggest-${id}`}
      className={`pointer-events-auto relative inline-flex h-5 items-center gap-0.5 rounded-full px-1.5 text-[11px] font-bold outline-none transition focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
        n
          ? `bg-[#fffbeb] text-[#b45309] ring-1 ring-[#fde68a] hover:bg-[#fef3c6] ${join ? "shadow-[0_0_0_3px_rgb(253_230_138/0.45)]" : ""}`
          : "text-[#90a1b9] hover:bg-brand-100 hover:text-ink-2"
      }`}
    >
      <Lightbulb size={13} strokeWidth={2.2} aria-hidden className={n ? "fill-[#fde68a]" : ""} />
      {n > 0 && <span className="tabular">{n}</span>}
    </button>
  );
}

/** "🌡 85.0/85.0 °C   💧 85.0/85.0 %" – actual (bold) / set, as on LG's Overview cards. */
function ReadingsLine({ readings, now }: { readings: ChamberReadings | null | undefined; now: number }) {
  const value = (actual: number | null | undefined, set: number | null | undefined, unit: string) => (
    <span className="tabular">
      <b className="font-semibold text-ink-2">{formatReading(actual)}</b>/{formatReading(set)} {unit}
    </span>
  );
  return (
    <span
      data-testid="chamber-readings"
      className="flex justify-between gap-2 whitespace-nowrap text-[11px] text-ink-3"
      title={readings?.at != null ? `Actual / set, read ${formatDateTime(readings.at, now)}` : undefined}
    >
      <span className="inline-flex items-center gap-1">
        <Thermometer size={12} aria-label="Temperature, actual / set" className="shrink-0" />
        {value(readings?.actualTemp, readings?.setTemp, "°C")}
      </span>
      <span className="inline-flex items-center gap-1">
        <Droplets size={12} aria-label="Humidity, actual / set" className="shrink-0" />
        {value(readings?.actualHumidity, readings?.setHumidity, "%")}
      </span>
    </span>
  );
}

/** "Runtime 6d 15h · Downtime 5d 15h" – what the chamber itself reported for the selected range; "…" while on its way. */
function MachineTimeLine({ figures, loading }: { figures: MachineTimeFigures | null | undefined; loading?: boolean }) {
  const show = (hours: number | undefined) => (hours != null ? formatDaysHours(hours, true) : figures === undefined && loading ? "…" : "—");
  return (
    <span className="flex justify-between gap-2 whitespace-nowrap text-[11px] text-ink-3">
      <span>
        Runtime <b className="tabular font-semibold text-ink-2">{show(figures?.runHours)}</b>
      </span>
      <span>
        Downtime <b className="tabular font-semibold text-ink-2">{show(figures?.downHours)}</b>
      </span>
    </span>
  );
}

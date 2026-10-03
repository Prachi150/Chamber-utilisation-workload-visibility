"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarRange } from "lucide-react";
import type { DowntimeEvent, TestRun } from "@/types/domain";
import type { ChamberRow } from "@/lib/utilisation/aggregate";
import { displaySpan, HOUR_MS } from "@/lib/utilisation/intervals";
import type { Range } from "@/lib/utilisation/periods";
import { buildAxis, packLanes, type TimeScale } from "@/lib/timeline/scale";
import { formatDateTime, formatDuration, formatHours, formatPct } from "@/lib/format";
import { Card } from "@/components/ui/Card";
import { SegmentedControl } from "@/components/ui/Controls";
import { EmptyState } from "@/components/ui/EmptyState";
import { TooltipBody, useFloatingTooltip } from "@/components/ui/Tooltip";
import { StatusChip } from "./visuals";

interface Props {
  rows: ChamberRow[];
  range: Range;
  now: number;
  scale: TimeScale;
  onScaleChange: (scale: TimeScale) => void;
  onSelectTest: (testId: string) => void;
  onSelectChamber: (chamberId: string) => void;
  busy?: boolean;
}

const LABEL_W = 212;
const LANE_H = 38;
const BAR_H = 30;
const ROW_PAD = 8;

/** Bar palette per status – light fills with dark text, like the plant's existing UI. */
const BAR: Record<TestRun["status"] | "downtime", { bar: string; accent: string; text: string; label: string }> = {
  planned: { bar: "bg-[#e3e0fb] ring-[#c5bef3]", accent: "bg-[#6b5ce7]", text: "text-[#3a2fb0]", label: "Planned" },
  running: { bar: "bg-[#cddffb] ring-[#a7c3f3]", accent: "bg-[#2a6ad8]", text: "text-[#173f94]", label: "Running" },
  completed: { bar: "bg-[#d0eedc] ring-[#a6dbbb]", accent: "bg-[#2f9257]", text: "text-[#17573a]", label: "Completed" },
  downtime: { bar: "bg-[#fbdccc] ring-[#f2b597]", accent: "bg-[#e2733b]", text: "text-[#8f3a12]", label: "Downtime" },
};

type BarItem =
  | { kind: "test"; id: string; start: number; end: number; test: TestRun }
  | { kind: "downtime"; id: string; start: number; end: number; event: DowntimeEvent };

const SCALE_OPTIONS: { value: TimeScale; label: string }[] = [
  { value: "day", label: "Daily" },
  { value: "week", label: "Weekly" },
  { value: "month", label: "Monthly" },
];

export function ChamberGantt({ rows, range, now, scale, onScaleChange, onSelectTest, onSelectChamber, busy }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState(0);
  const tip = useFloatingTooltip();

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setViewport(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const axis = useMemo(() => buildAxis(range, scale), [range, scale]);
  const span = range.end - range.start;
  const width = Math.max(viewport - LABEL_W, axis.columns.length * axis.minColWidth, 320);
  const x = (t: number) => ((Math.min(Math.max(t, range.start), range.end) - range.start) / span) * width;
  const msPerPx = span / width;
  const nowX = now >= range.start && now <= range.end ? x(now) : null;

  const laidOut = useMemo(
    () =>
      rows.map(({ chamber, stats }) => {
        const items: BarItem[] = [
          ...stats.tests.map((test) => ({ kind: "test" as const, id: test.id, test, ...displaySpan(test) })),
          ...stats.downtime.map((event) => ({ kind: "downtime" as const, id: event.id, event, start: event.start, end: event.end })),
        ];
        const lanes = packLanes(items, msPerPx, 6, 2);
        const laneCount = Math.max(1, ...lanes.map((l) => l.lane + 1));
        return { chamber, stats, lanes, height: laneCount * LANE_H + ROW_PAD * 2 };
      }),
    [rows, msPerPx],
  );

  const anyBars = laidOut.some((r) => r.lanes.length > 0);

  // Bring "now" into view when the range is wider than the screen.
  useEffect(() => {
    const el = scroller.current;
    if (!el || nowX == null || width <= viewport - LABEL_W) return;
    el.scrollLeft = Math.max(0, nowX - (viewport - LABEL_W) / 3);
  }, [nowX, width, viewport]);

  return (
    <Card
      id="test-timeline"
      title="Test plan timeline"
      subtitle="Planned, running and completed tests in every chamber · click a bar to see the test"
      busy={busy}
      actions={
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {(["planned", "running", "completed", "downtime"] as const).map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5 text-[11px] text-ink-2">
                <span aria-hidden className={`relative inline-block h-3 w-5 overflow-hidden rounded-[3px] ring-1 ring-inset ${BAR[k].bar}`}>
                  <span className={`absolute inset-y-0 left-0 w-[3px] ${BAR[k].accent}`} />
                </span>
                {BAR[k].label}
              </span>
            ))}
          </div>
          <SegmentedControl label="Time scale" hideLabel value={scale} options={SCALE_OPTIONS} onChange={onScaleChange} />
        </div>
      }
    >
      {rows.length === 0 ? (
        <EmptyState icon={<CalendarRange size={18} />} title="No chambers to show" description="No chambers match the current filters." />
      ) : (
        <div ref={scroller} className="relative isolate max-h-[calc(100vh-200px)] min-h-[360px] overflow-auto" data-testid="gantt-scroller">
          <div className="relative" style={{ width: LABEL_W + width }}>
            {/* Header */}
            <div className="sticky top-0 z-20 flex border-b border-line bg-surface">
              <div className="sticky left-0 z-30 flex shrink-0 items-end border-r border-line bg-surface px-4 pb-2 text-[11px] font-semibold text-ink-2" style={{ width: LABEL_W }}>
                Chamber
              </div>
              <div className="relative" style={{ width }}>
                <div className="relative h-6 border-b border-line">
                  {axis.groups.map((g) => (
                    <div key={g.key} className="absolute top-0 flex h-full items-center justify-center border-l border-line text-[11px] font-medium text-ink-2 first:border-l-0" style={{ left: x(g.start), width: x(g.end) - x(g.start) }}>
                      <span className="truncate px-2">{g.label}</span>
                    </div>
                  ))}
                </div>
                <div className="relative h-9">
                  {axis.columns.map((c) => (
                    <div
                      key={c.key}
                      className={`absolute top-0 flex h-full flex-col items-center justify-center border-l border-line leading-tight first:border-l-0 ${c.muted ? "bg-surface-2" : ""}`}
                      style={{ left: x(c.start), width: x(c.end) - x(c.start) }}
                      title={formatDateTime(c.start, now)}
                    >
                      <span className="truncate text-[11px] font-medium text-ink-2">{c.label}</span>
                      {c.sublabel && <span className="truncate text-[10px] text-ink-3">{c.sublabel}</span>}
                    </div>
                  ))}
                  {nowX != null && (
                    <span aria-hidden className="absolute bottom-0 size-0 -translate-x-1/2 border-x-[5px] border-t-[6px] border-x-transparent border-t-ink-3" style={{ left: nowX }} />
                  )}
                </div>
              </div>
            </div>

            {/* Body */}
            <div className="relative">
              {/* Gridlines, weekend shading and the "now" line sit behind the rows. */}
              <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: LABEL_W, width }}>
                {axis.columns.map((c) => (
                  <div key={c.key} className={`absolute inset-y-0 border-l border-line/70 first:border-l-0 ${c.muted ? "bg-surface-2/70" : ""}`} style={{ left: x(c.start), width: x(c.end) - x(c.start) }} />
                ))}
                {nowX != null && <div className="absolute inset-y-0 z-10 border-l border-dashed border-ink-3" style={{ left: nowX }} />}
              </div>

              {laidOut.map(({ chamber, stats, lanes, height }) => (
                <div key={chamber.id} className="relative flex border-b border-line last:border-b-0" data-testid={`gantt-row-${chamber.id}`}>
                  <button
                    type="button"
                    onClick={() => onSelectChamber(chamber.id)}
                    className="group sticky left-0 z-10 flex shrink-0 flex-col justify-center gap-1.5 border-r border-line bg-surface px-4 py-2 text-left outline-none hover:bg-brand-50 focus-visible:bg-brand-50"
                    style={{ width: LABEL_W, minHeight: height }}
                    title={`${chamber.name} · ${chamber.model} · occupied / in-service hours in this range`}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-[13px] font-semibold text-ink group-hover:text-brand-700">{chamber.name}</span>
                      {stats.hasData && <span className="tabular text-[12px] font-semibold text-ink-2">{formatPct(stats.utilisation, 0)}</span>}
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
                      <span className="text-[11px] text-ink-3">Not in service</span>
                    )}
                  </button>

                  <div className={`relative ${stats.hasData ? "" : "hatch-na"}`} style={{ width, height }}>
                    {lanes.length === 0 && stats.hasData && (
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-ink-3">No tests in this range</span>
                    )}
                    {lanes.map(({ item, lane }) => {
                      const left = x(item.start);
                      const w = Math.max(6, x(item.end) - left);
                      const top = ROW_PAD + lane * LANE_H + (LANE_H - BAR_H) / 2;
                      const clippedL = item.start < range.start;
                      const clippedR = item.end > range.end;
                      const radius = `${clippedL ? "rounded-l-none" : "rounded-l"} ${clippedR ? "rounded-r-none" : "rounded-r"}`;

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
                            className={`hatch-planned absolute flex items-center overflow-hidden text-left text-[12px] font-semibold shadow-[0_1px_2px_rgb(16_24_40/0.08)] ring-1 ring-inset outline-none hover:brightness-95 focus-visible:ring-2 focus-visible:ring-brand-500 ${radius} ${BAR.downtime.bar} ${BAR.downtime.text}`}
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
                          subtitle={`${chamber.name} · ${t.id}`}
                          rows={[
                            { label: "Status", value: <StatusChip status={t.status} /> },
                            { label: "Part", value: `${t.partName} (${t.partNumber})` },
                            { label: "Category", value: t.productCategory },
                            { label: t.actualStart ? "Started" : "Planned start", value: formatDateTime(item.start, now) },
                            { label: t.status === "completed" ? "Ended" : "Expected end", value: formatDateTime(item.end, now) },
                            { label: "Duration", value: formatDuration((item.end - item.start) / HOUR_MS) },
                          ]}
                          footer="Click to open the test"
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
                          className={`absolute flex items-center overflow-hidden text-left text-[12px] font-semibold shadow-[0_1px_2px_rgb(16_24_40/0.08)] ring-1 ring-inset outline-none transition-[filter] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-brand-500 ${radius} ${style.bar} ${style.text}`}
                          style={{ left, width: w, top, height: BAR_H }}
                        >
                          {progressPx > 0 && <span aria-hidden className="absolute inset-y-0 left-0 bg-[#a3c1f4]" style={{ width: progressPx }} />}
                          {!clippedL && <span aria-hidden className={`absolute inset-y-0 left-0 w-[3px] ${style.accent}`} />}
                          {w > 44 && <span className="relative truncate pl-3 pr-2">{t.testName}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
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

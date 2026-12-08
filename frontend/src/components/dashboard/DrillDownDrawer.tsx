"use client";

import { useState, type ReactNode } from "react";
import { ExternalLink, FileText, Loader2 } from "lucide-react";
import type { DowntimeEvent, LiveReadings, MachineTime, MachineTimeFigures, TestRun } from "@/types/domain";
import { chamberWindowDetail, phaseOf, type Engine, type HeatmapRow } from "@/lib/utilisation/aggregate";
import { displaySpan, HOUR_MS } from "@/lib/utilisation/intervals";
import type { Bucket, Range } from "@/lib/utilisation/periods";
import { formatDateTime, formatDaysHours, formatDuration, formatHours, formatPct, formatReading, formatWhen } from "@/lib/format";
import { Drawer } from "@/components/ui/Drawer";
import { EmptyState } from "@/components/ui/EmptyState";
import { Paginator } from "@/components/ui/Paginator";
import { heatBin, StatusChip, Swatch } from "./visuals";
import { useResultReport } from "@/hooks/useResultReport";

/** A chamber's own page in IOsense, when dashboard-config.json says where chamber pages are. */
export type ChamberLink = (chamberId: string) => string | null;

export type DrillSelection =
  | { kind: "chamber"; chamberId: string }
  | { kind: "cell"; chamberId: string; bucket: Bucket }
  | { kind: "test"; testId: string };

interface Props {
  selection: DrillSelection | null;
  engine: Engine;
  period: Range & { label: string };
  heatRows: HeatmapRow[];
  /** Runtime/downtime the chambers reported for the selected range (IOsense); replaces our own downtime figure. */
  machineTime?: MachineTime;
  /** Each chamber's latest temperature and humidity. */
  readings?: LiveReadings;
  chamberUrl?: ChamberLink;
  onClose: () => void;
  onSelect: (s: DrillSelection) => void;
}

export function DrillDownDrawer({ selection, engine, period, heatRows, machineTime, readings, chamberUrl, onClose, onSelect }: Props) {
  if (!selection) return null;
  // "Open Chamber 09 ↗" – only when chamber pages are configured.
  const handOff = (chamberId: string | undefined) => {
    const href = chamberId ? chamberUrl?.(chamberId) : null;
    return href ? <HandOff href={href} label={`Open ${engine.byId.get(chamberId!)?.chamber.name ?? "chamber"}`} /> : undefined;
  };
  if (selection.kind === "test") {
    const test = engine.dataset.tests.find((t) => t.id === selection.testId);
    return (
      <Drawer
        open
        onClose={onClose}
        title={test?.testName ?? "Test"}
        subtitle={test ? engine.byId.get(test.chamberId)?.chamber.name : undefined}
        footer={handOff(test?.chamberId)}
      >
        {test ? <TestSummary test={test} now={engine.now} onOpenChamber={() => onSelect({ kind: "chamber", chamberId: test.chamberId })} /> : <EmptyState title="Test not found" />}
      </Drawer>
    );
  }

  const window = selection.kind === "cell" ? selection.bucket : period;
  const detail = chamberWindowDetail(engine, selection.chamberId, window);
  if (!detail) return null;
  const { chamber, stats, now: live } = detail;
  const heatRow = heatRows.find((r) => r.chamber.id === chamber.id);
  const windowLabel = selection.kind === "cell" ? selection.bucket.longLabel : period.label;
  const phase = phaseOf(window, engine.now);
  // "Right now" and the next booking need data around today, which is loaded only for ranges that reach it.
  const { historyFrom, planningHorizon } = engine.dataset.coverage;
  const coversNow = historyFrom <= engine.now && engine.now < planningHorizon;
  const reading = readings?.byChamber[chamber.id];

  return (
    <Drawer
      open
      onClose={onClose}
      title={chamber.name}
      subtitle={`${windowLabel}${phase === "future" ? " · planned" : phase === "current" ? " · in progress" : ""}`}
      footer={handOff(chamber.id)}
    >
      <div className="space-y-5">
        {(coversNow || reading) && (
          <Section title="Right now">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              {chamber.model && <Field label="Type" value={chamber.model} />}
              {chamber.volumeM3 != null && <Field label="Volume" value={`${chamber.volumeM3} m³`} />}
              {chamber.supportedTestTypes && <Field label="Supported tests" value={chamber.supportedTestTypes.join(", ")} wide />}
              {coversNow && (
                <Field
                  label="Status"
                  value={
                    <span className="flex items-center gap-2">
                      <StatusChip status={live.state} />
                      {live.state === "running" && (
                        <span className="truncate">
                          {live.currentTest?.testName}
                          {live.runningCount > 1 && <span className="text-ink-3"> +{live.runningCount - 1} more</span>}
                        </span>
                      )}
                      {live.state === "down" && <span className="truncate">{live.currentDowntime?.note}</span>}
                    </span>
                  }
                  wide
                />
              )}
              {coversNow && live.state === "running" && live.busyUntil != null && (
                <Field label="Time remaining" value={formatDuration((live.busyUntil - engine.now) / HOUR_MS)} />
              )}
              {coversNow && (
                <Field label="Next available" value={live.state === "idle" ? "Available now" : formatWhen(live.busyUntil, engine.now)} />
              )}
              {coversNow && (
                <Field label="Next booking" value={live.nextTest ? formatWhen(live.nextTest.plannedStart, engine.now) : "No tests scheduled"} />
              )}
              {reading && (
                <>
                  <Field label="Temperature · actual / set" value={`${formatReading(reading.actualTemp)} °C / ${formatReading(reading.setTemp)} °C`} />
                  <Field label="Humidity · actual / set" value={`${formatReading(reading.actualHumidity)} % / ${formatReading(reading.setHumidity)} %`} />
                  {reading.at != null && (
                    <Field
                      label="Readings taken"
                      value={formatDateTime(reading.at, engine.now)}
                      wide
                    />
                  )}
                </>
              )}
            </dl>
          </Section>
        )}

        <Section title={selection.kind === "cell" ? "This time slot" : "This period"}>
          {stats.hasData ? (
            <>
              <div className={`grid gap-2 ${machineTime ? "grid-cols-3" : "grid-cols-4"}`}>
                <Metric label="Utilisation" value={formatPct(stats.utilisation)} />
                <Metric label="Occupied" value={formatHours(stats.occupiedHours)} />
                <Metric label="Idle" value={formatHours(stats.idleHours)} />
                {/* Recorded downtime events would show here; IOsense reports runtime/downtime totals below instead. */}
                {!machineTime && <Metric label="Downtime" value={formatHours(stats.downtimeHours)} />}
              </div>
              <div className="mt-2.5 flex h-2.5 overflow-hidden rounded-[3px] bg-idle" aria-hidden>
                <span className="bg-occupied" style={{ width: `${(stats.occupiedActualHours / stats.inServiceHours) * 100}%` }} />
                <span className="hatch-planned bg-occupied-planned" style={{ width: `${(stats.occupiedPlannedHours / stats.inServiceHours) * 100}%` }} />
                <span className="bg-other" style={{ width: `${(stats.otherOccupiedHours / stats.inServiceHours) * 100}%` }} />
                <span className="ml-auto bg-downtime" style={{ width: `${(stats.downtimeHours / stats.inServiceHours) * 100}%` }} />
              </div>
              {machineTime && selection.kind === "chamber" && <ChamberRunDown figures={machineTime.byChamber[chamber.id]} loading={machineTime.loading} note={machineTime.note} />}
            </>
          ) : (
            <EmptyState compact title="No utilisation data" />
          )}
          {selection.kind === "chamber" && heatRow && (
            <div className="mt-3">
              <div className="mb-1 text-[11px] text-ink-3">Across the period</div>
              <div className="grid gap-[2px]" style={{ gridTemplateColumns: `repeat(${heatRow.cells.length}, minmax(0, 1fr))` }}>
                {heatRow.cells.map((c) => {
                  const u = c.stats.hasData ? c.stats.utilisation : null;
                  const bin = u != null ? heatBin(u) : null;
                  return (
                    <button
                      key={c.bucket.key}
                      type="button"
                      title={`${c.bucket.longLabel}: ${formatPct(u, 0)}`}
                      onClick={() => onSelect({ kind: "cell", chamberId: chamber.id, bucket: c.bucket })}
                      className={`relative h-5 rounded-[2px] outline-none hover:ring-2 hover:ring-ink/40 focus-visible:ring-2 focus-visible:ring-brand-500 ${bin ? bin.bg : "hatch-na"}`}
                    >
                      {c.phase === "future" && bin && <span aria-hidden className="hatch-planned absolute inset-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {selection.kind === "cell" && (
            <button type="button" onClick={() => onSelect({ kind: "chamber", chamberId: chamber.id })} className="mt-2 text-xs font-medium text-brand-600 hover:underline">
              View whole period for {chamber.name}
            </button>
          )}
        </Section>

        <Section title={`Tests (${stats.tests.length})`}>
          {stats.tests.length === 0 ? (
            <EmptyState compact title="No tests in this window" />
          ) : (
            <TestList key={`${chamber.id}-${window.start}-${window.end}`} tests={stats.tests} now={engine.now} onSelect={(id) => onSelect({ kind: "test", testId: id })} />
          )}
        </Section>

        {stats.downtime.length > 0 && (
          <Section title={`Downtime (${stats.downtime.length})`}>
            <ul className="space-y-1.5">
              {stats.downtime.map((d) => (
                <DowntimeItem key={d.id} event={d} now={engine.now} />
              ))}
            </ul>
          </Section>
        )}
      </div>
    </Drawer>
  );
}

/** A chamber's tests, newest first, a page at a time. */
function TestList({ tests, now, onSelect }: { tests: TestRun[]; now: number; onSelect: (testId: string) => void }) {
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const sorted = [...tests].sort((a, b) => displaySpan(b).start - displaySpan(a).start);
  const shown = sorted.slice(page * pageSize, (page + 1) * pageSize);
  return (
    <div className="space-y-2.5">
      <ul className="divide-y divide-line rounded-md border border-line shadow-raised">
        {shown.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => onSelect(t.id)}
              className="flex w-full items-start justify-between gap-3 px-3 py-2 text-left outline-none hover:bg-brand-50 focus-visible:bg-brand-50"
            >
              <span className="min-w-0">
                <span className="block truncate text-xs font-medium text-ink">{t.testName}</span>
                <span className="block text-[11px] text-ink-3">
                  {t.partName} · {t.productCategory}
                </span>
                <span className="tabular block text-[11px] text-ink-3">
                  {formatDateTime(displaySpan(t).start, now)} → {formatDateTime(displaySpan(t).end, now)}
                </span>
              </span>
              <StatusChip status={t.status} />
            </button>
          </li>
        ))}
      </ul>
      {tests.length > 10 && (
        <Paginator
          page={page}
          pageSize={pageSize}
          total={tests.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(0);
          }}
        />
      )}
    </div>
  );
}

/** A completed test's way to its plan's result report: the newest one LG holds for the plan. */
function ResultReportLink({ planId, now }: { planId: string; now: number }) {
  const r = useResultReport(planId);
  return (
    <Section title="Result report">
      {r.status === "ready" && r.report ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <a
            href={r.report.url}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="result-report"
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-nav px-3.5 text-[13px] font-semibold text-white outline-none hover:bg-nav-2 focus-visible:ring-2 focus-visible:ring-brand-500/40"
          >
            <FileText size={15} aria-hidden /> Open result report <ExternalLink size={13} aria-hidden />
          </a>
          <span className="text-[11px] text-ink-3">
            Plan {planId}
            {r.report.at != null && <> · added {formatDateTime(r.report.at, now)}</>}
          </span>
        </div>
      ) : r.status === "ready" ? (
        <p className="text-xs text-ink-3">No result report for plan {planId} yet.</p>
      ) : r.status === "error" ? (
        <p role="alert" className="text-xs text-[#c10007]">
          The result report could not be looked up: {r.error}
        </p>
      ) : (
        <p className="flex items-center gap-1.5 text-xs text-ink-3">
          <Loader2 size={13} aria-hidden className="animate-spin" /> Looking for the result report of plan {planId}…
        </p>
      )}
    </Section>
  );
}

function TestSummary({ test, now, onOpenChamber }: { test: TestRun; now: number; onOpenChamber: () => void }) {
  const span = displaySpan(test);
  const plannedHours = (test.plannedEnd - test.plannedStart) / HOUR_MS;
  const elapsed = test.actualStart ? (Math.min(now, test.actualEnd ?? now) - test.actualStart) / HOUR_MS : 0;
  const progress = test.status === "running" || test.status === "downtime" ? Math.min(100, (elapsed / ((span.end - span.start) / HOUR_MS)) * 100) : test.status === "completed" ? 100 : 0;
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <StatusChip status={test.status} />
        <span className="text-xs text-ink-3">{test.testType}</span>
      </div>
      {(test.status === "running" || test.status === "downtime") && (
        <div>
          <div className="flex justify-between text-[11px] text-ink-3">
            <span>{formatDuration(elapsed)} elapsed</span>
            <span>{formatDuration((span.end - now) / HOUR_MS)} remaining</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-idle">
            <div className="h-full bg-occupied" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}
      {test.status === "completed" && test.planId && <ResultReportLink planId={test.planId} now={now} />}
      <Section title="Part">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
          <Field label="Product category" value={test.productCategory} />
          <Field label="Part name" value={test.partName} />
          <Field label="Part number" value={test.partNumber} />
          <Field label="Supplier" value={test.supplier} />
          <Field label="Quantity tested" value={`${test.quantity} pcs`} />
          {test.quantityDestroyed != null && <Field label="Quantity rejected" value={`${test.quantityDestroyed} pcs`} />}
          {test.inspector && <Field label="Inspector" value={test.inspector} />}
          {test.planId && <Field label="Reliability plan" value={test.planId} />}
        </dl>
      </Section>
      <Section title="Schedule">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
          <Field label="Planned start" value={formatDateTime(test.plannedStart, now)} />
          <Field label="Planned end" value={formatDateTime(test.plannedEnd, now)} />
          <Field label="Actual start" value={test.actualStart ? formatDateTime(test.actualStart, now) : "Not started"} />
          <Field
            label={test.status === "completed" ? "Actual end" : "Expected end"}
            value={formatDateTime(test.actualEnd ?? test.expectedEnd ?? test.plannedEnd, now)}
          />
          <Field label="Planned duration" value={formatDuration(plannedHours)} />
          <Field label={test.status === "completed" ? "Actual duration" : "Duration"} value={formatDuration((span.end - span.start) / HOUR_MS)} />
        </dl>
      </Section>
      <button type="button" onClick={onOpenChamber} className="text-xs font-medium text-brand-600 hover:underline">
        View chamber workload
      </button>
    </div>
  );
}

function DowntimeItem({ event, now }: { event: DowntimeEvent; now: number }) {
  const label = event.reason === "breakdown" ? "Breakdown" : event.reason === "calibration" ? "Calibration" : "Maintenance";
  return (
    <li className="flex items-start gap-2 text-xs">
      <Swatch kind="downtime" className="mt-1" />
      <span>
        <span className="font-medium text-ink">{label}</span>
        {event.note && <span className="text-ink-2"> – {event.note}</span>}
        {event.scheduled && <span className="ml-1 text-[11px] text-ink-3">(scheduled)</span>}
        <span className="tabular block text-[11px] text-ink-3">
          {formatDateTime(event.start, now)} → {formatDateTime(event.end, now)} · {formatDuration((event.end - event.start) / HOUR_MS)}
        </span>
      </span>
    </li>
  );
}

/** Opens the chamber's own page in a new tab. */
function HandOff({ label, href }: { label: string; href: string }) {
  return (
    <div className="flex justify-end">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded bg-nav px-3 text-xs font-medium text-white outline-none hover:bg-nav-2 focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-1"
      >
        {label} <ExternalLink size={13} aria-hidden />
      </a>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : undefined}>
      <dt className="text-[11px] text-ink-3">{label}</dt>
      <dd className="mt-0.5 min-w-0 text-ink">{value}</dd>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-line bg-surface-2 px-2.5 py-1.5">
      <div className="text-[10.5px] text-ink-3">{label}</div>
      <div className="tabular text-[15px] font-semibold text-ink">{value}</div>
    </div>
  );
}

/** Runtime and downtime as the chamber's own IOsense page shows them, for the same date range. */
function ChamberRunDown({ figures, loading, note }: { figures: MachineTimeFigures | null | undefined; loading?: boolean; note?: string }) {
  const pending = figures === undefined && loading;
  return (
    <div className="mt-3 rounded border border-line p-2.5">
      <div className="grid grid-cols-2 gap-2">
        <Metric label="Runtime" value={pending ? "Loading…" : formatDaysHours(figures?.runHours)} />
        <Metric label="Downtime" value={pending ? "Loading…" : formatDaysHours(figures?.downHours)} />
      </div>
      {!figures && !pending && <p className="mt-1.5 text-[11px] text-ink-3">{note ?? "Not available for this date range."}</p>}
    </div>
  );
}

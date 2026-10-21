"use client";

import { useCallback, useMemo, useState } from "react";
import { AlertTriangle, FileSpreadsheet, Filter, Loader2, RefreshCw } from "lucide-react";
import { useDashboardFilters } from "@/hooks/useDashboardFilters";
import { useReferenceClock, useWorkloadData } from "@/hooks/useWorkloadData";
import { buildDashboardModel, chamberWindowDetail, createEngine } from "@/lib/utilisation/aggregate";
import { ACTIVE_DEFINITION } from "@/lib/utilisation/definition";
import { buildPeriod, type Range } from "@/lib/utilisation/periods";
import { autoScale, type TimeScale } from "@/lib/timeline/scale";
import { formatDateTime } from "@/lib/format";
import { isSyntheticSource } from "@/services/workloadService";
import { exportWorkloadWorkbook } from "@/services/exportWorkbook";
import { EmptyState } from "@/components/ui/EmptyState";
import { DashboardFilters } from "./DashboardFilters";
import { DrillDownDrawer, type DashboardNavigation, type DrillSelection } from "./DrillDownDrawer";
import { ChamberGantt } from "./ChamberGantt";

interface Props {
  /** Optional hand-off into the host application's Chamber / Test Detail pages. */
  navigation?: DashboardNavigation;
}

export function ChamberUtilisationDashboard({ navigation }: Props) {
  const clock = useReferenceClock();
  const { filters, update, setRange, reset } = useDashboardFilters(clock.now);
  const [selection, setSelection] = useState<DrillSelection | null>(null);
  // Time scale chosen on the timeline; falls back to a fit for the range whenever the range changes.
  const [scaleChoice, setScaleChoice] = useState<{ rangeKey: string; scale: TimeScale } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const period = useMemo(
    () => (filters && clock.now != null ? buildPeriod({ granularity: filters.granularity, selection: filters.range, now: clock.now }) : null),
    [filters, clock.now],
  );
  const workload = useWorkloadData(period, clock.now);

  const engine = useMemo(() => (workload.data && filters ? createEngine(workload.data, filters, ACTIVE_DEFINITION) : null), [workload.data, filters]);
  const model = useMemo(() => (engine && period ? buildDashboardModel(engine, period) : null), [engine, period]);

  const selectChamber = useCallback((chamberId: string) => setSelection({ kind: "chamber", chamberId }), []);
  const selectTest = useCallback((testId: string) => setSelection({ kind: "test", testId }), []);
  const closeDrawer = useCallback(() => setSelection(null), []);
  const itemsForWindow = useCallback(
    (chamberId: string, w: Range) => {
      const stats = engine ? chamberWindowDetail(engine, chamberId, w)?.stats : undefined;
      return { tests: stats?.tests ?? [], downtime: stats?.downtime ?? [] };
    },
    [engine],
  );

  const busy = workload.isRefreshing;
  const now = clock.now;
  const rangeKey = period ? `${period.start}-${period.end}` : "";
  const timeScale: TimeScale = scaleChoice?.rangeKey === rangeKey ? scaleChoice.scale : period ? autoScale(period) : "day";

  const exportExcel = async () => {
    if (!model || !period || !filters || now == null) return;
    setExporting(true);
    setExportError(null);
    try {
      await exportWorkloadWorkbook({ rows: model.chamberRows, period, filters, definition: ACTIVE_DEFINITION, now });
    } catch (e) {
      setExportError(e instanceof Error ? e.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  };

  return (
    // The page scrolls with the browser's own scrollbar; the timeline never scrolls inside itself.
    <div className="flex min-h-full flex-1 flex-col">
      <AppBar synthetic={isSyntheticSource()}>
        {now != null && (
          <span className="hidden whitespace-nowrap text-xs text-white/60 md:inline">
            Data as of <span className="tabular font-medium text-white/90">{formatDateTime(now, now)}</span>
          </span>
        )}
        <button type="button" onClick={exportExcel} disabled={!model || exporting} className={BAR_BUTTON}>
          {exporting ? <Loader2 size={13} className="animate-spin" /> : <FileSpreadsheet size={13} />} Export Excel
        </button>
        <button type="button" onClick={clock.refresh} disabled={workload.status === "loading"} className={BAR_BUTTON}>
          <RefreshCw size={13} className={workload.status === "loading" ? "animate-spin" : ""} /> Refresh
        </button>
      </AppBar>
      <main className="mx-auto w-full max-w-[1720px] flex-1 px-4 pb-10 lg:px-6">
        {!filters || !period || now == null || workload.isInitialLoad || (!model && workload.status !== "error") ? (
          <TimelineSkeleton />
        ) : !model ? (
          <div className="mt-4 rounded-md border border-line bg-surface">
            <EmptyState
              icon={<AlertTriangle size={18} />}
              title="Unable to load chamber workload"
              description={workload.error ?? "The workload service did not respond."}
              action={
                <button type="button" onClick={workload.retry} className="h-8 rounded bg-brand-600 px-3 text-xs font-medium text-white hover:bg-brand-700">
                  Retry
                </button>
              }
            />
          </div>
        ) : (
          <>
            <div className="relative z-30 -mx-4 border-b border-line bg-page px-4 py-2.5 lg:-mx-6 lg:px-6">
              <DashboardFilters
                filters={filters}
                chambers={workload.data?.chambers ?? []}
                now={now}
                onChange={update}
                onRangeChange={setRange}
                onReset={reset}
              />
            </div>

            {exportError && (
              <div role="alert" className="mt-3 flex items-center gap-2 rounded border border-[#f6d6c3] bg-[#fdf0e8] px-3 py-2 text-xs text-[#a4471a]">
                <AlertTriangle size={14} /> Excel export failed. {exportError}
              </div>
            )}

            {workload.status === "error" && (
              <div role="alert" className="mt-3 flex items-center gap-2 rounded border border-[#f6d6c3] bg-[#fdf0e8] px-3 py-2 text-xs text-[#a4471a]">
                <AlertTriangle size={14} /> Could not refresh – showing the last loaded data. {workload.error}
                <button type="button" onClick={workload.retry} className="ml-auto font-medium underline">
                  Retry
                </button>
              </div>
            )}

            {model.testFiltersActive && (
              <p className="mt-3 flex items-center gap-2 text-xs text-ink-2">
                <Filter size={13} className="text-accent-600" />
                Showing only{" "}
                <b className="font-semibold text-ink">
                  {[filters.testType, filters.productCategory, filters.testStatus]
                    .filter((v) => v !== "all")
                    .join(" · ")}
                </b>{" "}
                tests.
              </p>
            )}

            <div className="mt-3">
              <ChamberGantt
                rows={model.chamberRows}
                range={period}
                now={now}
                scale={timeScale}
                onScaleChange={(scale) => setScaleChoice({ rangeKey, scale })}
                onSelectTest={selectTest}
                onSelectChamber={selectChamber}
                itemsForWindow={itemsForWindow}
                busy={busy}
              />
            </div>

            {engine && (
              <DrillDownDrawer
                selection={selection}
                engine={engine}
                period={period}
                heatRows={model.heatmap.rows}
                navigation={navigation}
                onClose={closeDrawer}
                onSelect={setSelection}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}

/** Mirrors the loaded layout (filters + timeline) so the first paint does not jump. */
function TimelineSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading chamber workload" className="mt-3 space-y-3">
      <div className="h-14 animate-pulse rounded-md border border-line bg-surface" />
      <div className="h-[640px] animate-pulse rounded-md border border-line bg-surface" />
    </div>
  );
}

const BAR_BUTTON =
  "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded border border-white/20 px-2.5 text-[13px] font-medium text-white/90 outline-none transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-50";

/** Single page header: title on the left, data timestamp and page actions on the right. */
function AppBar({ synthetic, children }: { synthetic: boolean; children: React.ReactNode }) {
  return (
    <header className="bg-nav text-white">
      <div className="mx-auto flex min-h-14 w-full max-w-[1720px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 lg:px-6">
        <div className="flex min-w-0 items-baseline gap-3">
          <h1 className="whitespace-nowrap text-[17px] font-semibold tracking-tight">Chamber Utilisation</h1>
          <p className="hidden truncate text-[13px] text-white/60 lg:block">Capacity, workload and availability across reliability test chambers</p>
        </div>
        <div className="flex items-center gap-2.5">
          {synthetic && (
            <span
              title="This prototype runs on a synthetic data layer. Connect the on-prem workload API to show live data."
              className="hidden shrink-0 rounded border border-[#f2c879]/60 bg-[#f2c879]/10 px-2 py-0.5 text-[11px] font-medium text-[#f6d79b] sm:inline"
            >
              Prototype · synthetic data
            </span>
          )}
          {children}
        </div>
      </div>
    </header>
  );
}

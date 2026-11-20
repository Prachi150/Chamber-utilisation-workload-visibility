"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, FileSpreadsheet, Info, Lightbulb, Loader2, RefreshCw } from "lucide-react";
import { useDashboardFilters } from "@/hooks/useDashboardFilters";
import { useReferenceClock, useWorkloadData } from "@/hooks/useWorkloadData";
import { buildDashboardModel, chamberWindowDetail, createEngine } from "@/lib/utilisation/aggregate";
import { ACTIVE_DEFINITION } from "@/lib/utilisation/definition";
import { buildPeriod, type Range } from "@/lib/utilisation/periods";
import { autoScale, type TimeScale } from "@/lib/timeline/scale";
import { getDataSource, type ChamberDataSource } from "@/services/data-source";
import { loadRuntimeConfig, previewOn } from "@/lib/runtimeConfig";
import { exportWorkloadWorkbook } from "@/services/exportWorkbook";
import { EmptyState } from "@/components/ui/EmptyState";
import { DashboardFilters } from "./DashboardFilters";
import { DrillDownDrawer, type ChamberLink, type DrillSelection } from "./DrillDownDrawer";
import { ChamberGantt } from "./ChamberGantt";
import { KpiCards } from "./KpiCards";
import { kpiFigures, liveFocus, withFocus } from "@/lib/utilisation/kpis";
import { SignInRequired } from "./SignInRequired";
import { firstSuggestedChamber, SuggestionsPanel } from "./SuggestionsPanel";
import { useTestSuggestions } from "@/hooks/useTestSuggestions";
import { canGoInNow, filterItems, suggestionsByChamber } from "@/lib/suggestions";
import { chamberStates } from "@/lib/chamberState";

/** Signs in from a `?token=` link, if there is one. Resolves to why it failed, if it did. */
async function signInFromLink(source: ChamberDataSource): Promise<string | null> {
  const token = source.auth?.takeTokenFromUrl();
  if (!token) return null;
  try {
    await source.auth?.signIn(token);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "Sign-in failed.";
  }
}

export function ChamberUtilisationDashboard() {
  // Set on the client once the site's dashboard-config.json (the IOsense address) is read and any
  // `?token=` link has signed in: nothing loads, or asks to sign in, before that.
  const [source, setSource] = useState<ChamberDataSource | null>(null);
  const [preview, setPreview] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const linkSignIn = useRef<Promise<string | null> | null>(null);
  useEffect(() => {
    let alive = true;
    loadRuntimeConfig().then(async () => {
      // Outside LG (our server, `next dev`): made-up data through the same IOsense code.
      if (previewOn()) {
        linkSignIn.current ??= import("@/services/data-source/iosense/preview").then(({ startPreview }) => {
          startPreview();
          return null;
        });
        if (alive) setPreview(true);
      }
      const ds = getDataSource();
      linkSignIn.current ??= signInFromLink(ds); // once, even if React re-runs this effect
      const error = await linkSignIn.current;
      if (!alive) return;
      setLinkError(error);
      setSource(ds);
    });
    return () => {
      alive = false;
    };
  }, []);
  const clock = useReferenceClock(source != null);
  const { filters, update, setRange, setKpi, reset } = useDashboardFilters(clock.now);
  const [selection, setSelection] = useState<DrillSelection | null>(null);
  // Time scale chosen on the timeline; falls back to a fit for the range whenever the range changes.
  const [scaleChoice, setScaleChoice] = useState<{ rangeKey: string; scale: TimeScale } | null>(null);
  const [exporting, setExporting] = useState(false);
  // The chamber the suggestions panel shows; null when closed.
  const [suggestFor, setSuggestFor] = useState<string | null>(null);
  // Bumped by Refresh so suggestions reload even within the same minute.
  const [refreshes, setRefreshes] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);

  const period = useMemo(
    () => (filters && clock.now != null ? buildPeriod({ granularity: filters.granularity, selection: filters.range, now: clock.now }) : null),
    [filters, clock.now],
  );
  const workload = useWorkloadData(period, clock.now);
  // What is drawn: the period the loaded data belongs to. A newly picked range replaces it once its data is in.
  const shown = workload.loadedPeriod ?? period;

  // The KPIs count what the filters select; a picked KPI card then narrows what is shown below it.
  const baseEngine = useMemo(() => (workload.data && filters ? createEngine(workload.data, filters, ACTIVE_DEFINITION) : null), [workload.data, filters]);
  const baseModel = useMemo(() => (baseEngine && shown ? buildDashboardModel(baseEngine, shown) : null), [baseEngine, shown]);
  // Running / Idle / Inactive per chamber: its Runtime signal (D20) and the tests running in it, whatever the filters.
  const states = useMemo(
    () => (workload.data ? chamberStates(workload.data.chambers, workload.data.tests, workload.readings) : undefined),
    [workload.data, workload.readings],
  );
  const kpis = useMemo(
    () => (baseModel && shown && clock.now != null ? kpiFigures(baseModel.chamberRows, baseModel.kpis.total.utilisation, shown, clock.now, states) : null),
    [baseModel, shown, clock.now, states],
  );
  const focus = filters && kpis ? liveFocus(filters.kpi, kpis) : null;
  const shownFilters = useMemo(() => (filters && kpis ? withFocus(filters, focus, kpis, workload.data?.tests ?? []) : filters), [filters, focus, kpis, workload.data]);
  const engine = useMemo(
    () => (focus && workload.data && shownFilters ? createEngine(workload.data, shownFilters, ACTIVE_DEFINITION) : baseEngine),
    [focus, workload.data, shownFilters, baseEngine],
  );
  // Each chamber's own IOsense page, for the range on screen (when dashboard-config.json says where they are).
  const chamberUrl = useMemo<ChamberLink | undefined>(() => {
    const page = source?.chamberPageUrl;
    if (!page || !shown) return undefined;
    return (chamberId) => page(chamberId, { from: shown.start, to: shown.end });
  }, [source, shown]);
  const model = useMemo(() => (focus && engine && shown ? buildDashboardModel(engine, shown) : baseModel), [focus, engine, shown, baseModel]);

  const showTimeline = useCallback(() => document.getElementById("test-timeline")?.scrollIntoView({ behavior: "smooth", block: "start" }), []);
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

  const retry = workload.retry;
  // Moves the clock to now and always reloads, even within the same minute.
  const refresh = useCallback(() => {
    clock.refresh();
    retry();
    setRefreshes((n) => n + 1);
  }, [clock, retry]);

  // Pending test items LG suggests chambers for, narrowed by Product category and Test type.
  const tests = useTestSuggestions(period, clock.now, refreshes);
  const pending = useMemo(() => (tests.suggestions && filters ? filterItems(tests.suggestions.items, filters) : []), [tests.suggestions, filters]);
  const allChambers = workload.data?.chambers;
  const byChamber = useMemo(
    () => (tests.suggestions && allChambers ? suggestionsByChamber(pending, allChambers.map((c) => c.id)) : undefined),
    [tests.suggestions, allChambers, pending],
  );
  const nameOf = useCallback((id: string) => allChambers?.find((c) => c.id === id)?.name ?? id, [allChambers]);
  const goInNow = pending.filter((i) => i.suggestions.some(canGoInNow)).length;
  const closeSuggestions = useCallback(() => setSuggestFor(null), []);

  // Filter choices come from the data, so they always match the source's own wording.
  const options = useMemo(() => {
    const uniq = (vals: string[]) => [...new Set(vals)].sort((a, b) => a.localeCompare(b));
    const tests = workload.data?.tests ?? [];
    return { testTypes: uniq(tests.map((t) => t.testType)), categories: uniq(tests.map((t) => t.productCategory)) };
  }, [workload.data]);

  const machineTime = workload.machineTime;
  const readings = workload.readings;
  const notices = [...(workload.data?.notices ?? []), ...(machineTime?.note ? [machineTime.note] : []), ...(readings?.note ? [readings.note] : [])];

  const busy = workload.isRefreshing;
  const now = clock.now;
  const rangeKey = shown ? `${shown.start}-${shown.end}` : "";
  const timeScale: TimeScale = scaleChoice?.rangeKey === rangeKey ? scaleChoice.scale : shown ? autoScale(shown) : "day";

  const exportExcel = async () => {
    if (!model || !shown || !filters || now == null) return;
    setExporting(true);
    setExportError(null);
    try {
      await exportWorkloadWorkbook({ rows: model.chamberRows, period: shown, filters: shownFilters ?? filters, definition: ACTIVE_DEFINITION, now, machineTime });
    } catch (e) {
      setExportError(e instanceof Error ? e.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  };

  return (
    // The page scrolls with the browser's own scrollbar; the timeline never scrolls inside itself.
    <div className="flex min-h-full flex-1 flex-col">
      <AppBar preview={preview}>
        <button
          type="button"
          onClick={() => model && setSuggestFor(firstSuggestedChamber(model.chamberRows.map((r) => r.chamber), byChamber ?? {}))}
          disabled={!model}
          aria-label={tests.suggestions ? `Suggestions: ${goInNow} pending test item${goInNow === 1 ? "" : "s"} can go in now` : "Suggestions"}
          className={BAR_BUTTON}
        >
          <Lightbulb size={16} strokeWidth={2.2} className="fill-[#fde68a] text-[#b45309]" /> Suggestions
          {tests.suggestions ? (
            <span className="tabular rounded-full bg-[#fef3c6] px-1.5 text-[11px] font-bold leading-[18px] text-[#973c00]">{goInNow}</span>
          ) : (
            tests.loading && <Loader2 size={13} className="animate-spin text-ink-3" aria-hidden />
          )}
        </button>
        <button type="button" onClick={exportExcel} disabled={!model || exporting} className={BAR_BUTTON}>
          {exporting ? <Loader2 size={16} className="animate-spin" /> : <FileSpreadsheet size={16} />} Export Excel
        </button>
        <button type="button" onClick={refresh} disabled={workload.status === "loading"} className={BAR_BUTTON}>
          <RefreshCw size={16} className={workload.status === "loading" ? "animate-spin" : ""} /> Refresh
        </button>
      </AppBar>
      <main className="mx-auto w-full max-w-[1720px] flex-1 px-4 pb-10 pt-5 sm:px-6">
        {workload.status === "signin" ? (
          // Why the link's token failed matters only until something has loaded.
          <SignInRequired reason={(workload.data ? null : linkError) ?? workload.error} portalUrl={source?.auth?.portalUrl} />
        ) : !filters || !period || !shown || now == null || workload.isInitialLoad || (!model && workload.status !== "error") ? (
          <TimelineSkeleton />
        ) : !model ? (
          <div className="rounded-2xl border border-line bg-surface">
            <EmptyState
              icon={<AlertTriangle size={18} />}
              title="Unable to load chamber workload"
              description={workload.error ?? "The workload service did not respond."}
              action={
                <button type="button" onClick={workload.retry} className="h-9 rounded-lg bg-nav px-4 text-[13px] font-semibold text-white hover:bg-nav-2">
                  Retry
                </button>
              }
            />
          </div>
        ) : (
          <>
            <div className="relative z-30 rounded-2xl border border-line bg-surface p-2.5 shadow-sm">
              <DashboardFilters
                filters={filters}
                chambers={workload.data?.chambers ?? []}
                testTypes={options.testTypes}
                categories={options.categories}
                now={now}
                onChange={update}
                onRangeChange={setRange}
                onReset={reset}
              />
            </div>

            {kpis && (
              <div className="mt-5">
                <KpiCards figures={kpis} focus={focus} onFocus={setKpi} onShowTimeline={showTimeline} />
              </div>
            )}

            {exportError && (
              <div role="alert" className="mt-4 flex items-center gap-2 rounded-xl border border-[#ffe2e2] bg-[#fef2f2] px-3 py-2 text-xs text-[#c10007]">
                <AlertTriangle size={14} /> Excel export failed. {exportError}
              </div>
            )}

            {workload.status === "error" && (
              <div role="alert" className="mt-4 flex items-center gap-2 rounded-xl border border-[#ffe2e2] bg-[#fef2f2] px-3 py-2 text-xs text-[#c10007]">
                <AlertTriangle size={14} /> Could not refresh – showing the last loaded data. {workload.error}
                <button type="button" onClick={workload.retry} className="ml-auto font-medium underline">
                  Retry
                </button>
              </div>
            )}

            {notices.length > 0 && (
              <div role="note" className="mt-4 flex gap-2 rounded-xl border border-[#fee685] bg-[#fffbeb] px-3 py-2 text-xs text-[#973c00]">
                <Info size={14} className="mt-px shrink-0 text-[#bb4d00]" />
                <ul className="space-y-0.5">
                  {notices.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-5">
              <ChamberGantt
                rows={model.chamberRows}
                range={shown}
                now={now}
                scale={timeScale}
                onScaleChange={(scale) => setScaleChoice({ rangeKey, scale })}
                onSelectTest={selectTest}
                onSelectChamber={selectChamber}
                itemsForWindow={itemsForWindow}
                machineTime={machineTime}
                readings={readings}
                chamberUrl={chamberUrl}
                busy={busy}
                suggestions={byChamber}
                onSuggest={setSuggestFor}
                states={states}
              />
            </div>

            <SuggestionsPanel
              chamberId={suggestFor}
              chambers={model.chamberRows.map((r) => r.chamber)}
              nameOf={nameOf}
              byChamber={byChamber ?? {}}
              items={pending}
              data={tests.suggestions}
              loading={tests.loading}
              periodLabel={period.rangeLabel}
              filterLabel={[...filters.productCategories, ...filters.testTypes].join(" · ") || null}
              states={states}
              now={now}
              onSelect={setSuggestFor}
              onClose={closeSuggestions}
            />

            {engine && (
              <DrillDownDrawer
                selection={selection}
                engine={engine}
                period={shown}
                heatRows={model.heatmap.rows}
                machineTime={machineTime}
                readings={readings}
                states={states}
                chamberUrl={chamberUrl}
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
  // RTMS secondary button.
  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-[#314158] outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-50";

/** Single page header: title on the left, page actions on the right. */
function AppBar({ preview, children }: { preview: boolean; children: React.ReactNode }) {
  return (
    <header className="border-b border-line bg-surface text-ink">
      <div className="mx-auto flex w-full max-w-[1720px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3.5 sm:px-6">
        <div className="flex min-w-0 items-baseline gap-3">
          <h1 className="truncate text-lg font-bold leading-tight text-ink">Chamber Utilisation</h1>
        </div>
        <div className="flex items-center gap-2">
          {preview && (
            <span data-testid="preview-badge" className="rounded border border-[#fee685] bg-[#fffbeb] px-2 py-0.5 text-[11px] font-medium text-[#973c00]">
              Preview · made-up data
            </span>
          )}
          {children}
        </div>
      </div>
    </header>
  );
}

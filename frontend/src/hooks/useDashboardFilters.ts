"use client";

import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import type { ProductCategory, TestStatus, TestType } from "@/types/domain";
import {
  bestGranularity,
  isPresetId,
  PRESET_BY_ID,
  selectionRange,
  type Granularity,
  type RangeSelection,
} from "@/lib/utilisation/periods";
import type { WorkloadFilters } from "@/lib/utilisation/aggregate";
import type { KpiFocus } from "@/lib/utilisation/kpis";

const KPI_FOCUS: KpiFocus[] = ["running", "idle", "inactive"];

export interface DashboardFilterState extends WorkloadFilters {
  /** The KPI card picked, if any; one at a time, applied on top of the filters above. */
  kpi: KpiFocus | null;
  /** Derived from the range (column size for per-period breakdowns); not user-selectable. */
  granularity: Granularity;
  range: RangeSelection;
}

const STATUSES: TestStatus[] = ["planned", "running", "downtime", "cancelled", "completed"];

export const defaultFilters = (): DashboardFilterState => ({
  granularity: "month",
  range: { kind: "preset", preset: "currentMonth" },
  chamberIds: [],
  testTypes: [],
  productCategories: [],
  testStatuses: [],
  kpi: null,
});

/** Local date-time without zone, e.g. 2026-10-01T14:00 – readable in a shared URL. */
const toParam = (ms: number) => format(ms, "yyyy-MM-dd'T'HH:mm");
const fromParam = (s: string | null) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(s)) return null;
  const ms = new Date(s.length === 10 ? `${s}T00:00` : s).getTime();
  return Number.isNaN(ms) ? null : ms;
};

const listParam = (p: URLSearchParams, key: string) => [...new Set(p.getAll(key).map((v) => v.trim()).filter(Boolean))];

function parse(search: string, now: number): DashboardFilterState {
  const p = new URLSearchParams(search);
  const base = defaultFilters();
  const preset = p.get("range");
  const from = fromParam(p.get("from"));
  const to = fromParam(p.get("to"));
  const range: RangeSelection =
    from != null && to != null && to > from ? { kind: "custom", start: from, end: to } : isPresetId(preset) ? { kind: "preset", preset } : base.range;
  const preferred = range.kind === "preset" ? PRESET_BY_ID[range.preset].granularity : undefined;
  return {
    granularity: bestGranularity(selectionRange(range, now), preferred) ?? base.granularity,
    range,
    // Comma-separated ids; a single id (older links) parses the same way.
    chamberIds: (p.get("chamber") ?? "").split(",").map((v) => v.trim()).filter((v) => /^[\w.-]{1,64}$/.test(v)),
    // Repeated keys (?type=MP&type=Reliability): LG's wording may itself contain commas.
    testTypes: listParam(p, "type") as TestType[],
    productCategories: listParam(p, "category") as ProductCategory[],
    testStatuses: listParam(p, "status").filter((s): s is TestStatus => STATUSES.includes(s as TestStatus)),
    // "active" is what the Running Chambers card was called before.
    kpi: KPI_FOCUS.find((k) => k === (p.get("kpi") === "active" ? "running" : p.get("kpi"))) ?? null,
  };
}

function serialise(f: DashboardFilterState): string {
  const p = new URLSearchParams(window.location.search);
  const set = (k: string, v: string | null) => (v == null ? p.delete(k) : p.set(k, v));
  set("range", f.range.kind === "preset" && f.range.preset !== "currentMonth" ? f.range.preset : null);
  set("from", f.range.kind === "custom" ? toParam(f.range.start) : null);
  set("to", f.range.kind === "custom" ? toParam(f.range.end) : null);
  set("chamber", f.chamberIds.length ? f.chamberIds.join(",") : null);
  const setList = (k: string, vs: string[]) => {
    p.delete(k);
    for (const v of vs) p.append(k, v);
  };
  setList("type", f.testTypes);
  setList("category", f.productCategories);
  setList("status", f.testStatuses);
  set("kpi", f.kpi);
  for (const legacy of ["date", "g", "view"]) p.delete(legacy); // keys from earlier versions
  const qs = p.toString();
  return qs ? `?${qs}` : window.location.pathname;
}

/**
 * Filter state mirrored to the URL so any view can be bookmarked or shared.
 * `now` comes from the caller so tests/demos can pin the clock (?now=…).
 */
export function useDashboardFilters(now: number | null) {
  const [filters, setFilters] = useState<DashboardFilterState | null>(null);

  useEffect(() => {
    if (now == null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- URL is only readable after mount.
    setFilters((prev) => prev ?? parse(window.location.search, now));
  }, [now]);

  useEffect(() => {
    if (!filters) return;
    const next = serialise(filters);
    const current = window.location.search || window.location.pathname;
    if (next !== current) window.history.replaceState(null, "", next);
  }, [filters]);

  const update = useCallback((patch: Partial<WorkloadFilters>) => {
    setFilters((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  /** Apply a new range; granularity follows the preset, or the finest fit for a custom span. */
  const setRange = useCallback(
    (range: RangeSelection) => {
      if (now == null) return;
      setFilters((prev) => {
        if (!prev) return prev;
        // Presets carry their natural granularity; custom ranges get the finest that stays readable.
        const preferred = range.kind === "preset" ? PRESET_BY_ID[range.preset].granularity : undefined;
        return { ...prev, range, granularity: bestGranularity(selectionRange(range, now), preferred) ?? prev.granularity };
      });
    },
    [now],
  );

  const setKpi = useCallback((kpi: KpiFocus | null) => setFilters((prev) => (prev ? { ...prev, kpi } : prev)), []);

  const reset = useCallback(() => setFilters(defaultFilters()), []);

  return { filters, update, setRange, setKpi, reset };
}

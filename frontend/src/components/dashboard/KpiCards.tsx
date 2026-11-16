"use client";

import type { ReactNode } from "react";
import { CircleCheckBig, CircleX, ListChecks, TrendingUp } from "lucide-react";
import type { ChamberRow } from "@/lib/utilisation/aggregate";
import { formatPct } from "@/lib/format";

export interface KpiFigures {
  /** Occupied ÷ available hours over the selected range, chambers in scope; null without data. */
  utilisation: number | null;
  /** Tests "In Progress" among the tests in the selected range. */
  activeTests: number;
  /** Chambers with tests in the range but none in progress. */
  idleChambers: number;
  /** Chambers with no tests at all in the range. */
  inactiveChambers: number;
}

/** The four headline figures for the selected range and filters. */
export function kpiFigures(rows: ChamberRow[], utilisation: number | null): KpiFigures {
  const measured = rows.filter((r) => r.stats.hasData);
  const inProgress = (r: ChamberRow) => r.stats.tests.filter((t) => t.status === "running").length;
  return {
    utilisation,
    activeTests: measured.reduce((n, r) => n + inProgress(r), 0),
    idleChambers: measured.filter((r) => r.stats.tests.length > 0 && inProgress(r) === 0).length,
    inactiveChambers: measured.filter((r) => r.stats.tests.length === 0).length,
  };
}

/** "04", as LG's dashboards show small counts. */
const count = (n: number) => String(n).padStart(2, "0");

/** KPI tiles in the RTMS style: a tinted icon square, the label, the figure. */
export function KpiCards({ figures }: { figures: KpiFigures }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="kpis">
      <Kpi icon={<TrendingUp size={22} />} tint="bg-[#f5f3ff] text-[#7008e7]" label="Overall Utilization" value={formatPct(figures.utilisation, 0)} />
      <Kpi icon={<ListChecks size={22} />} tint="bg-[#eff6ff] text-[#1447e6]" label="Total Active Tests" value={count(figures.activeTests)} />
      <Kpi icon={<CircleCheckBig size={22} />} tint="bg-[#ecfdf5] text-[#007a55]" label="Total Idle Chambers" value={count(figures.idleChambers)} />
      <Kpi icon={<CircleX size={22} />} tint="bg-[#f1f5f9] text-[#45556c]" label="Total Inactive Chambers" value={count(figures.inactiveChambers)} />
    </div>
  );
}

function Kpi({ icon, tint, label, value }: { icon: ReactNode; tint: string; label: string; value: string }) {
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-line/80 bg-surface p-4 shadow-card">
      <span aria-hidden className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${tint}`}>
        {icon}
      </span>
      <div className="min-w-0">
        <div className="truncate text-[13px] font-medium text-ink-3">{label}</div>
        <div className="tabular text-2xl font-bold leading-tight text-ink">{value}</div>
      </div>
    </div>
  );
}

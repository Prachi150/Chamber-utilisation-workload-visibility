"use client";

import type { ReactNode } from "react";
import { ArrowDown, CircleCheckBig, CircleX, ListChecks, ListFilter, TrendingUp, X } from "lucide-react";
import type { ChamberRow, WorkloadFilters } from "@/lib/utilisation/aggregate";
import type { KpiFocus } from "@/hooks/useDashboardFilters";
import { formatPct } from "@/lib/format";

export interface KpiFigures {
  /** Occupied ÷ available hours over the selected range, chambers in scope; null without data. */
  utilisation: number | null;
  /** Tests "In Progress" among the tests in the selected range. */
  activeTests: number;
  /** Chambers with tests in the range but none in progress. */
  idleChamberIds: string[];
  /** Chambers with no tests at all in the range. */
  inactiveChamberIds: string[];
}

/** The four headline figures for the selected range and filters. */
export function kpiFigures(rows: ChamberRow[], utilisation: number | null): KpiFigures {
  const measured = rows.filter((r) => r.stats.hasData);
  const inProgress = (r: ChamberRow) => r.stats.tests.filter((t) => t.status === "running").length;
  return {
    utilisation,
    activeTests: measured.reduce((n, r) => n + inProgress(r), 0),
    idleChamberIds: measured.filter((r) => r.stats.tests.length > 0 && inProgress(r) === 0).map((r) => r.chamber.id),
    inactiveChamberIds: measured.filter((r) => r.stats.tests.length === 0).map((r) => r.chamber.id),
  };
}

/** "04", as LG's dashboards show small counts. */
const count = (n: number) => String(n).padStart(2, "0");

/** The card picked, if it still counts anything: an empty pick would otherwise read as "all chambers". */
export function liveFocus(focus: KpiFocus | null, f: KpiFigures): KpiFocus | null {
  const size = { active: f.activeTests, idle: f.idleChamberIds.length, inactive: f.inactiveChamberIds.length };
  return focus && size[focus] > 0 ? focus : null;
}

/** The filters with the picked card applied on top. */
export function withFocus<T extends WorkloadFilters>(filters: T, focus: KpiFocus | null, f: KpiFigures): T {
  if (focus === "active") return { ...filters, testStatuses: ["running"] };
  if (focus === "idle") return { ...filters, chamberIds: f.idleChamberIds };
  if (focus === "inactive") return { ...filters, chamberIds: f.inactiveChamberIds };
  return filters;
}

interface Props {
  /** Counted with the filters only, so the figures stay put while a card is picked. */
  figures: KpiFigures;
  /** The card picked (see liveFocus). */
  focus: KpiFocus | null;
  onFocus: (focus: KpiFocus | null) => void;
  /** Overall Utilization takes you to the timeline. */
  onShowTimeline: () => void;
}

/**
 * KPI tiles in the RTMS style: a tinted icon square, the label, the figure. Picking one narrows the
 * dashboard to what it counts, one card at a time; picking it again shows everything again.
 */
export function KpiCards({ figures, focus, onFocus, onShowTimeline }: Props) {
  const { idleChamberIds: idle, inactiveChamberIds: inactive } = figures;
  const pick = (k: KpiFocus) => () => onFocus(focus === k ? null : k);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="kpis">
      <Kpi
        icon={<TrendingUp size={22} />}
        tint="bg-[#f5f3ff] text-[#7008e7]"
        label="Overall Utilization"
        value={formatPct(figures.utilisation, 0)}
        hint="Go to the timeline"
        onClick={onShowTimeline}
      />
      <Kpi
        icon={<ListChecks size={22} />}
        tint="bg-[#eff6ff] text-[#1447e6]"
        label="Total Active Tests"
        value={count(figures.activeTests)}
        on={focus === "active"}
        hint={focus === "active" ? "Show everything again" : "Show only the tests in progress"}
        onClick={pick("active")}
        disabled={figures.activeTests === 0}
      />
      <Kpi
        icon={<CircleCheckBig size={22} />}
        tint="bg-[#ecfdf5] text-[#007a55]"
        label="Total Idle Chambers"
        value={count(idle.length)}
        on={focus === "idle"}
        hint={focus === "idle" ? "Show everything again" : "Show only the idle chambers"}
        onClick={pick("idle")}
        disabled={idle.length === 0}
      />
      <Kpi
        icon={<CircleX size={22} />}
        tint="bg-[#f1f5f9] text-[#45556c]"
        label="Total Inactive Chambers"
        value={count(inactive.length)}
        on={focus === "inactive"}
        hint={focus === "inactive" ? "Show everything again" : "Show only the inactive chambers"}
        onClick={pick("inactive")}
        disabled={inactive.length === 0}
      />
    </div>
  );
}

interface KpiProps {
  icon: ReactNode;
  tint: string;
  label: string;
  value: string;
  /** What a click does, shown on hover. */
  hint: string;
  onClick: () => void;
  /** This tile's filter is applied (a toggle); undefined for tiles that only navigate. */
  on?: boolean;
  disabled?: boolean;
}

function Kpi({ icon, tint, label, value, hint, onClick, on, disabled }: KpiProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={on}
      title={disabled ? undefined : hint}
      className={`group relative flex items-center gap-4 rounded-2xl border bg-surface p-4 text-left shadow-card outline-none transition focus-visible:ring-2 focus-visible:ring-brand-500/40 enabled:cursor-pointer enabled:hover:border-line-strong enabled:hover:shadow-md ${
        on ? "border-brand-500 ring-1 ring-brand-500 enabled:hover:border-brand-500" : "border-line/80"
      }`}
    >
      <span aria-hidden className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${tint}`}>
        {icon}
      </span>
      <div className="min-w-0">
        <div className="truncate text-[13px] font-medium text-ink-3">{label}</div>
        <div className="tabular text-2xl font-bold leading-tight text-ink">{value}</div>
      </div>
      {!disabled && (
        <span aria-hidden className={`absolute right-4 top-4 transition ${on ? "text-brand-600" : "text-[#90a1b9] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"}`}>
          {on ? <X size={16} /> : on === undefined ? <ArrowDown size={16} /> : <ListFilter size={16} />}
        </span>
      )}
    </button>
  );
}

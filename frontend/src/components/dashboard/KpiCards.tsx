"use client";

import type { ReactNode } from "react";
import { ArrowDown, CircleCheckBig, CircleX, LayoutGrid, ListFilter, PlayCircle, TrendingUp, X } from "lucide-react";
import { format } from "date-fns";
import type { KpiFigures, KpiFocus } from "@/lib/utilisation/kpis";
import { formatPct } from "@/lib/format";

/** "04", as LG's dashboards show small counts. */
const count = (n: number) => String(n).padStart(2, "0");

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
  const { chamberIds: all, runningChamberIds: running, idleChamberIds: idle, inactiveChamberIds: inactive } = figures;
  // Running and Idle are a snapshot: now, or the nearest moment of a range in the past or future.
  const when = figures.live ? "now" : `on ${format(figures.at, "d MMM")}`;
  const pick = (k: KpiFocus) => () => onFocus(focus === k ? null : k);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" data-testid="kpis">
      <Kpi
        icon={<LayoutGrid size={22} />}
        tint="bg-[#eef2ff] text-[#4338ca]"
        label="Total Chambers"
        value={count(all.length)}
        hint="Show all chambers again"
        hoverIcon={<X size={16} />}
        onClick={() => onFocus(null)}
        disabled={focus == null}
      />
      <Kpi
        icon={<TrendingUp size={22} />}
        tint="bg-[#f5f3ff] text-[#7008e7]"
        label="Overall Utilization"
        value={formatPct(figures.utilisation, 0)}
        hint="Go to the timeline"
        onClick={onShowTimeline}
      />
      <Kpi
        icon={<PlayCircle size={22} />}
        tint="bg-[#fefce8] text-[#a16207]"
        label="Running Chambers"
        value={count(running.length)}
        note={figures.live ? undefined : when}
        on={focus === "running"}
        hint={focus === "running" ? "Show everything again" : `Show only the chambers running a test ${when}`}
        onClick={pick("running")}
        disabled={running.length === 0}
      />
      <Kpi
        icon={<CircleCheckBig size={22} />}
        tint="bg-[#ecfdf5] text-[#007a55]"
        label="Idle Chambers"
        value={count(idle.length)}
        note={figures.live ? undefined : when}
        on={focus === "idle"}
        hint={focus === "idle" ? "Show everything again" : `Show only the chambers with nothing running ${when}`}
        onClick={pick("idle")}
        disabled={idle.length === 0}
      />
      <Kpi
        icon={<CircleX size={22} />}
        tint="bg-[#f1f5f9] text-[#45556c]"
        label="Inactive Chambers"
        value={count(inactive.length)}
        on={focus === "inactive"}
        hint={focus === "inactive" ? "Show everything again" : "Show only the chambers with nothing booked in the range"}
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
  /** When the figure applies, if not the obvious (e.g. "on 30 Sep" for a past range). */
  note?: string;
  /** What a click does, shown on hover. */
  hint: string;
  onClick: () => void;
  /** This tile's filter is applied (a toggle); undefined for tiles that only navigate. */
  on?: boolean;
  disabled?: boolean;
  /** The icon shown on hover, when not the usual one. */
  hoverIcon?: ReactNode;
}

function Kpi({ icon, tint, label, value, note, hint, onClick, on, disabled, hoverIcon }: KpiProps) {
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
        <div className="truncate text-[13px] font-medium text-ink-3">
          {label}
          {note && <span className="font-normal text-[#90a1b9]"> · {note}</span>}
        </div>
        <div className="tabular text-2xl font-bold leading-tight text-ink">{value}</div>
      </div>
      {!disabled && (
        <span aria-hidden className={`absolute right-4 top-4 transition ${on ? "text-brand-600" : "text-[#90a1b9] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"}`}>
          {on ? <X size={16} /> : (hoverIcon ?? (on === undefined ? <ArrowDown size={16} /> : <ListFilter size={16} />))}
        </span>
      )}
    </button>
  );
}

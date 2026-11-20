import type { WorkloadRowStatus } from "@/lib/utilisation/aggregate";
import type { ChamberState } from "@/lib/chamberState";

/* ---------------------------- Status chips ---------------------------- */

const STATUS_STYLE: Record<WorkloadRowStatus, { label: string; chip: string; dot: string }> = {
  // RTMS status badges: blue-50/700, emerald-50/700, slate-100/600, amber-50/800.
  running: { label: "In Progress", chip: "bg-[#eff6ff] text-[#1447e6] ring-[#bedbff]", dot: "bg-[#3b7ddd]" },
  planned: { label: "Not Started", chip: "bg-[#f1f5f9] text-[#45556c] ring-[#cad5e2]", dot: "bg-[#7b8494]" },
  downtime: { label: "Downtime", chip: "bg-[#fffbeb] text-[#973c00] ring-[#fee685]", dot: "bg-[#e59a12]" },
  cancelled: { label: "Cancelled", chip: "bg-[#fef2f2] text-[#c10007] ring-[#ffc9c9]", dot: "bg-[#dc2626]" },
  completed: { label: "Completed", chip: "bg-[#ecfdf5] text-[#007a55] ring-[#a4f4cf]", dot: "bg-[#12a37a]" },
  idle: { label: "Idle", chip: "bg-surface-2 text-ink-2 ring-line", dot: "bg-ink-3" },
  down: { label: "Down", chip: "bg-[#fffbeb] text-[#973c00] ring-[#fee685]", dot: "bg-downtime" },
};

export function StatusChip({ status }: { status: WorkloadRowStatus }) {
  const s = STATUS_STYLE[status];
  return (
    <span className={`inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[11px] font-medium ring-1 ring-inset ${s.chip}`}>
      <span aria-hidden className={`size-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

/* ----------------------------- Chamber status ----------------------------- */

/** Running / Idle / Inactive from the Runtime signal (D20), in the KPI cards' colours. */
export const CHAMBER_STATE: Record<ChamberState, { label: string; meaning: string; dot: string; chip: string }> = {
  running: { label: "Running", meaning: "switched on, test running", dot: "bg-[#3b7ddd]", chip: "bg-[#eff6ff] text-[#1447e6] ring-[#bedbff]" },
  idle: { label: "Idle", meaning: "switched on, no test running", dot: "bg-[#12a37a]", chip: "bg-[#ecfdf5] text-[#007a55] ring-[#a4f4cf]" },
  inactive: { label: "Inactive", meaning: "switched off", dot: "bg-[#90a1b9]", chip: "bg-[#f1f5f9] text-[#45556c] ring-[#cad5e2]" },
};

export function ChamberStateChip({ state }: { state: ChamberState }) {
  const s = CHAMBER_STATE[state];
  return (
    <span className={`inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[11px] font-medium ring-1 ring-inset ${s.chip}`}>
      <span aria-hidden className={`size-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

/* ----------------------- Sequential utilisation ramp ----------------------- */

/** Binned ramp: discrete classes read faster than a continuous gradient. */
export const HEAT_BINS = [
  { min: 0, max: 0, label: "0%", bg: "bg-heat-0", text: "text-ink-3" },
  { min: 0, max: 20, label: "1–20", bg: "bg-heat-1", text: "text-ink" },
  { min: 20, max: 40, label: "20–40", bg: "bg-heat-2", text: "text-ink" },
  { min: 40, max: 60, label: "40–60", bg: "bg-heat-3", text: "text-ink" },
  { min: 60, max: 80, label: "60–80", bg: "bg-heat-4", text: "text-white" },
  { min: 80, max: 100, label: "80–100", bg: "bg-heat-5", text: "text-white" },
] as const;

export function heatBin(utilisation: number) {
  if (utilisation <= 0.05) return HEAT_BINS[0];
  if (utilisation < 20) return HEAT_BINS[1];
  if (utilisation < 40) return HEAT_BINS[2];
  if (utilisation < 60) return HEAT_BINS[3];
  if (utilisation < 80) return HEAT_BINS[4];
  return HEAT_BINS[5];
}

/* ------------------------------ Legend keys ------------------------------ */

export type SwatchKind = "occupied" | "planned" | "other" | "downtime" | "idle" | "na";

const SWATCH: Record<SwatchKind, string> = {
  occupied: "bg-occupied",
  planned: "bg-occupied-planned hatch-planned",
  other: "bg-other",
  downtime: "bg-downtime",
  idle: "bg-idle ring-1 ring-inset ring-line-strong",
  na: "hatch-na ring-1 ring-inset ring-line-strong",
};

export function Swatch({ kind, className = "" }: { kind: SwatchKind; className?: string }) {
  return <span aria-hidden className={`inline-block size-2.5 shrink-0 rounded-[2px] ${SWATCH[kind]} ${className}`} />;
}

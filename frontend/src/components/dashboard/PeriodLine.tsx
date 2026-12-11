"use client";

import { useState } from "react";
import type { Bucket } from "@/lib/utilisation/periods";
import { formatPct } from "@/lib/format";

export interface PeriodPoint {
  bucket: Bucket;
  /** Utilisation 0–100, or null where there is no data. */
  u: number | null;
  /** Still ahead: booked, not yet run. */
  future: boolean;
}

interface Props {
  points: PeriodPoint[];
  /** What one point is, e.g. "month". */
  unit: string;
  onPick: (bucket: Bucket) => void;
}

const H = 112; // plot height, px
const LINE = "#155dfc";

/**
 * A chamber's utilisation across the period as a line: one point per timeline column, the part
 * still ahead dashed, gaps where there is no data. Hover a point for its figure; click it for that
 * slot alone.
 */
export function PeriodLine({ points, unit, onPick }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const n = points.length;
  // x in 0–100 (viewBox units, stretched to the width), y in px.
  const x = (i: number) => ((i + 0.5) / n) * 100;
  const y = (u: number) => H - (Math.min(100, Math.max(0, u)) / 100) * H;

  // Runs of consecutive points with data, split where the past turns into the planned future.
  const runs: { future: boolean; idx: number[] }[] = [];
  points.forEach((p, i) => {
    if (p.u == null) return;
    const last = runs[runs.length - 1];
    const joined = last && last.idx[last.idx.length - 1] === i - 1 && points[i - 1].u != null;
    if (joined && last.future === p.future) last.idx.push(i);
    else if (joined) runs.push({ future: p.future, idx: [last.idx[last.idx.length - 1], i] });
    else runs.push({ future: p.future, idx: [i] });
  });
  const path = (idx: number[]) => idx.map((i, k) => `${k ? "L" : "M"}${x(i)},${y(points[i].u!)}`).join("");
  const area = (idx: number[]) => `${path(idx)}L${x(idx[idx.length - 1])},${H}L${x(idx[0])},${H}Z`;

  const tick = (i: number) => points[i].bucket.label + (points[i].bucket.sublabel && unit !== "hour" ? ` ${points[i].bucket.sublabel}` : "");
  const ticks = n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : points.map((_, i) => i);
  const h = hover != null ? points[hover] : null;

  return (
    <div className="relative select-none pl-9" onMouseLeave={() => setHover(null)}>
      {/* Grid: recessive lines at 0, 50 and 100 %. */}
      {[100, 50, 0].map((g) => (
        <div key={g} aria-hidden className="absolute inset-x-0 flex items-center" style={{ top: y(g) - 6 }}>
          <span className="tabular w-9 shrink-0 pr-1.5 text-right text-[10px] leading-3 text-ink-3">{g}%</span>
          <span className={`h-px flex-1 ${g === 0 ? "bg-line-strong" : "bg-line"}`} />
        </div>
      ))}

      <div className="relative" style={{ height: H }}>
        <svg aria-hidden viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          {runs
            .filter((r) => !r.future && r.idx.length > 1)
            .map((r) => (
              <path key={`a${r.idx[0]}`} d={area(r.idx)} fill={LINE} fillOpacity={0.08} />
            ))}
          {runs.map((r) =>
            r.idx.length > 1 ? (
              <path
                key={`l${r.idx[0]}-${r.future}`}
                d={path(r.idx)}
                fill="none"
                stroke={LINE}
                strokeWidth={2}
                strokeDasharray={r.future ? "4 4" : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ) : null,
          )}
        </svg>
        {/* Lone points (no neighbour with data) still show; the hovered one gets a dot and a crosshair. */}
        {points.map((p, i) =>
          p.u != null && !runs.some((r) => r.idx.length > 1 && r.idx.includes(i)) ? (
            <span key={`p${i}`} aria-hidden className="absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${x(i)}%`, top: y(p.u), background: LINE }} />
          ) : null,
        )}
        {h && (
          <>
            <span aria-hidden className="absolute inset-y-0 w-px -translate-x-1/2 bg-ink-3/40" style={{ left: `${x(hover!)}%` }} />
            {h.u != null && (
              <span
                aria-hidden
                className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface shadow"
                style={{ left: `${x(hover!)}%`, top: y(h.u), background: LINE }}
              />
            )}
            <div
              role="status"
              className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-line bg-surface px-2 py-1 text-[11px] shadow-popover"
              style={{ left: `${Math.min(85, Math.max(15, x(hover!)))}%` }}
            >
              <span className="text-ink-3">{h.bucket.longLabel}</span>{" "}
              <b className="tabular text-ink">{formatPct(h.u, 0)}</b>
              {h.future && h.u != null && <span className="text-ink-3"> · planned</span>}
            </div>
          </>
        )}
        {/* Hit targets: a full-height column per point, wider than the mark. */}
        <div className="absolute inset-0 flex">
          {points.map((p, i) => (
            <button
              key={p.bucket.key}
              type="button"
              data-testid="period-cell"
              title={`${p.bucket.longLabel}: ${formatPct(p.u, 0)}`}
              aria-label={`${p.bucket.longLabel}: ${formatPct(p.u, 0)}${p.future ? ", planned" : ""}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onClick={() => onPick(p.bucket)}
              className="h-full min-w-0 flex-1 cursor-pointer outline-none focus-visible:bg-brand-50/60"
            />
          ))}
        </div>
      </div>

      {/* A few x labels: first, middle, last. */}
      <div aria-hidden className="relative mt-1 h-4">
        {ticks.map((i) => (
          <span
            key={i}
            className="absolute whitespace-nowrap text-[10px] text-ink-3"
            style={{ left: `${x(i)}%`, transform: i === 0 ? "translateX(-15%)" : i === n - 1 ? "translateX(-85%)" : "translateX(-50%)" }}
          >
            {tick(i)}
          </span>
        ))}
      </div>
    </div>
  );
}

"use client";

import type { ReactNode } from "react";

export interface Option<T extends string> {
  value: T;
  label: string;
}

/** Shared look of the filter triggers, as in RTMS: "Label Value ⌄" on a white pill. */
export const TRIGGER =
  "flex h-9 items-center gap-2 rounded-lg border bg-surface pl-3 pr-2 text-[13px] text-[#314158] outline-none transition hover:border-line-strong focus-visible:ring-2 focus-visible:ring-brand-500/40";
/** The same pill, smaller: for a header that also carries a legend and a toggle on one line. */
export const TRIGGER_SM =
  "flex h-8 items-center gap-1.5 rounded-lg border bg-surface pl-2.5 pr-1.5 text-xs text-[#314158] outline-none transition hover:border-line-strong focus-visible:ring-2 focus-visible:ring-brand-500/40";
/** A filter that is not on its default (RTMS: slate-400 border). */
export const TRIGGER_ACTIVE = "border-[#90a1b9]";

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  hideLabel?: boolean;
}

export function SegmentedControl<T extends string>({ label, value, options, onChange, hideLabel }: SegmentedProps<T>) {
  return (
    <div className="flex flex-col gap-1">
      <span className={hideLabel ? "sr-only" : "text-[11px] font-medium uppercase tracking-wide text-ink-3"}>{label}</span>
      <div role="radiogroup" aria-label={label} className="inline-flex gap-0.5 rounded-lg bg-[#f1f5f9] p-0.5">
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(o.value)}
              className={`h-7 rounded-md px-3 text-xs font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                selected ? "bg-surface text-ink shadow-sm" : "text-ink-2 hover:text-ink"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function IconButton({
  label,
  onClick,
  children,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex size-8 items-center justify-center rounded border border-line bg-surface text-ink-2 outline-none transition-colors hover:border-line-strong hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

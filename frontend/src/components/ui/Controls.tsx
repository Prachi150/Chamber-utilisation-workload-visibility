"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

export interface Option<T extends string> {
  value: T;
  label: string;
}

interface SelectProps<T extends string> {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  width?: string;
  id: string;
}

/** Labelled native select – accessible and keyboard-friendly by default. */
export function FilterSelect<T extends string>({ label, value, options, onChange, width = "w-40", id }: SelectProps<T>) {
  const active = value !== "all";
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[11px] font-medium uppercase tracking-wide text-ink-3">
        {label}
      </label>
      <div className={`relative ${width}`}>
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value as T)}
          className={`h-8 w-full appearance-none truncate rounded border bg-surface pl-2.5 pr-7 text-[13px] text-ink outline-none transition-colors hover:border-line-strong focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-100 ${
            active ? "border-brand-500 bg-brand-50" : "border-line"
          }`}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown size={14} aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-ink-3" />
      </div>
    </div>
  );
}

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
      <div role="radiogroup" aria-label={label} className="inline-flex h-8 rounded border border-line bg-surface-2 p-0.5">
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(o.value)}
              className={`rounded-[3px] px-3 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-500 ${
                selected ? "bg-surface text-brand-700 shadow-[0_1px_2px_rgb(16_24_40/0.12)]" : "text-ink-2 hover:text-ink"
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

"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface Option<T extends string> {
  value: T;
  label: string;
}

interface SelectProps<T extends string> {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  id: string;
}

/** Shared look of the filter triggers, as in RTMS: "Label Value ⌄" on a white pill. */
export const TRIGGER =
  "flex h-9 items-center gap-2 rounded-lg border bg-surface pl-3 pr-2 text-[13px] text-[#314158] outline-none transition hover:border-line-strong focus-visible:ring-2 focus-visible:ring-brand-500/40";
/** A filter that is not on its default (RTMS: slate-400 border). */
export const TRIGGER_ACTIVE = "border-[#90a1b9]";

/**
 * A filter pill with its own dropdown, as in RTMS: "Label Value ⌄", then a rounded panel with a
 * checkmark on the chosen option. Arrow keys move, Enter picks, Esc or a click outside closes.
 */
export function FilterSelect<T extends string>({ label, value, options, onChange, id }: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const active = value !== "all";
  const current = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const show = () => {
    setCursor(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (v: T) => {
    onChange(v);
    setOpen(false);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") setOpen(false);
    else if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) show();
    else if (open && e.key === "ArrowDown") setCursor((c) => Math.min(options.length - 1, c + 1));
    else if (open && e.key === "ArrowUp") setCursor((c) => Math.max(0, c - 1));
    else if (open && (e.key === "Enter" || e.key === " ")) pick(options[cursor].value);
    else return;
    e.preventDefault();
  };

  return (
    <div ref={root} className="relative" onKeyDown={onKey}>
      <button
        type="button"
        id={id}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        onClick={() => (open ? setOpen(false) : show())}
        className={`${TRIGGER} ${active ? TRIGGER_ACTIVE : "border-line"}`}
      >
        <span className="whitespace-nowrap text-ink-3">{label}</span>
        <span className="max-w-[200px] truncate font-semibold text-ink">{current?.label}</span>
        <ChevronDown size={16} aria-hidden className={`shrink-0 text-[#90a1b9] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          className="absolute left-0 top-full z-30 mt-1.5 max-h-80 min-w-full overflow-auto rounded-xl border border-line bg-surface p-1.5 shadow-popover"
        >
          {options.map((o, i) => {
            const selected = o.value === value;
            return (
              <li
                key={o.value}
                role="option"
                aria-selected={selected}
                onMouseEnter={() => setCursor(i)}
                onClick={() => pick(o.value)}
                className={`flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-2 text-[13px] ${i === cursor ? "bg-[#f1f5f9]" : ""} ${
                  selected ? "font-semibold text-ink" : "text-[#314158]"
                }`}
              >
                <Check size={16} aria-hidden className={`shrink-0 ${selected ? "text-brand-600" : "invisible"}`} />
                {o.label}
              </li>
            );
          })}
        </ul>
      )}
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
      <div role="radiogroup" aria-label={label} className="inline-flex gap-0.5 rounded-xl bg-[#f1f5f9] p-1">
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(o.value)}
              className={`h-8 rounded-lg px-3.5 text-[13px] font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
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

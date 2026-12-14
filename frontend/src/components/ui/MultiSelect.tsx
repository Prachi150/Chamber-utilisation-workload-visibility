"use client";

import { TRIGGER_ACTIVE, TRIGGER_SM } from "@/components/ui/Controls";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";

export interface MultiOption {
  value: string;
  label: string;
  /** Shown in small print on the right, e.g. a chamber's model. */
  hint?: string;
}

interface Props {
  id: string;
  /** "Chamber", "Test type", … – shown on the pill. */
  label: string;
  /** Plural for counts and the panel, e.g. "chambers". */
  noun: string;
  options: MultiOption[];
  /** Selected values; empty means all. */
  value: string[];
  onChange: (values: string[]) => void;
}

/**
 * A filter allowing any combination of values: tick individual ones, select all, or clear.
 * Changes apply immediately. Long lists get a search box.
 */
export function MultiSelect({ id, label, noun, options, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const searchable = options.length > 8;

  const isAll = value.length === 0;
  // While the list is open it keeps its own explicit selection, so "nothing ticked" stays
  // visibly empty (the dashboard meanwhile shows all) instead of snapping back to all ticked.
  const [draft, setDraft] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const onDown = (e: MouseEvent) => root.current && !root.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(q)) : options;
  }, [options, query]);

  const openList = () => {
    setDraft(new Set(isAll ? options.map((o) => o.value) : value));
    setQuery("");
    setOpen(true);
  };

  /** Apply immediately. Every option ticked, or none, both mean "all". */
  const commit = (next: Set<string>) => {
    setDraft(next);
    onChange(next.size === 0 || next.size === options.length ? [] : options.filter((o) => next.has(o.value)).map((o) => o.value));
  };

  const toggle = (v: string) => {
    const next = new Set(draft);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    commit(next);
  };

  const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  const left = options.filter((o) => !value.includes(o.value));
  // The pill says what is picked: "Cancelled", "All except Cancelled", or "Not Started +2".
  const shown = isAll
    ? "All"
    : value.length === 1
      ? labelOf(value[0])
      : left.length === 1 && options.length > 2
        ? `All except ${left[0].label}`
        : `${labelOf(value[0])} +${value.length - 1}`;

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        id={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-value`}
        title={isAll ? undefined : value.map(labelOf).join(", ")}
        onClick={() => (open ? setOpen(false) : openList())}
        className={`${TRIGGER_SM} text-left ${isAll ? "border-line" : TRIGGER_ACTIVE}`}
      >
        <span id={`${id}-label`} className="whitespace-nowrap text-ink-3">
          {label}
        </span>
        <span id={`${id}-value`} className="max-w-[180px] truncate font-semibold text-ink">
          {shown}
        </span>
        <ChevronDown size={14} aria-hidden className={`shrink-0 text-[#90a1b9] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`Select ${noun}`}
          className="absolute left-0 top-[calc(100%+6px)] z-30 flex w-72 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-popover"
        >
          <div className="border-b border-line p-2">
            {searchable && (
              <div className="relative mb-2">
                <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
                <input
                  ref={search}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`Search ${noun}…`}
                  aria-label={`Search ${noun}`}
                  className="h-8 w-full rounded border border-line pl-8 pr-7 text-[13px] outline-none placeholder:text-ink-3 focus-visible:border-brand-500 [&::-webkit-search-cancel-button]:hidden"
                />
                {query && (
                  <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-3 hover:text-ink">
                    <X size={13} />
                  </button>
                )}
              </div>
            )}
            <div className="flex items-center justify-between px-0.5 text-xs">
              <span className="text-ink-3">
                {draft.size === 0 ? "None ticked · showing all" : draft.size === options.length ? `All ${options.length} selected` : `${draft.size} of ${options.length} selected`}
              </span>
              <span className="flex gap-3">
                <button
                  type="button"
                  onClick={() => commit(new Set(options.map((o) => o.value)))}
                  disabled={draft.size === options.length}
                  className="font-medium text-brand-600 hover:underline disabled:text-ink-3 disabled:no-underline"
                >
                  Select all
                </button>
                <button type="button" onClick={() => commit(new Set())} disabled={draft.size === 0} className="font-medium text-brand-600 hover:underline disabled:text-ink-3 disabled:no-underline">
                  Clear
                </button>
              </span>
            </div>
          </div>

          <div className="scroll-thin max-h-80 overflow-y-auto py-1">
            {visible.length === 0 && <p className="px-3 py-4 text-center text-xs text-ink-3">No {noun} match “{query}”.</p>}
            {visible.map((o) => (
              <label key={o.value} className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50">
                <input type="checkbox" checked={draft.has(o.value)} onChange={() => toggle(o.value)} className="size-3.5 accent-brand-600" />
                <span className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
                  <span className="text-[13px] font-medium text-ink">{o.label}</span>
                  {o.hint && <span className="truncate text-[11px] text-ink-3">{o.hint}</span>}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import type { Chamber } from "@/types/domain";

interface Props {
  chambers: Chamber[];
  /** Selected chamber ids; empty means all chambers. */
  value: string[];
  onChange: (ids: string[]) => void;
}

/**
 * Chamber filter allowing any combination of chambers: tick individual ones,
 * select all, or clear. Changes apply immediately.
 */
export function ChamberMultiSelect({ chambers, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const isAll = value.length === 0;
  // While the list is open it keeps its own explicit selection, so "nothing ticked" stays
  // visibly empty (the timeline meanwhile shows all) instead of snapping back to all ticked.
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const isChecked = (id: string) => draft.has(id);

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
    return q ? chambers.filter((c) => `${c.name} ${c.model ?? ""} ${c.id}`.toLowerCase().includes(q)) : chambers;
  }, [chambers, query]);

  const openList = () => {
    setDraft(new Set(isAll ? chambers.map((c) => c.id) : value));
    setOpen(true);
  };

  /** Apply immediately. Every chamber ticked, or none, both mean "all chambers" for the timeline. */
  const commit = (ids: Set<string>) => {
    setDraft(ids);
    onChange(ids.size === 0 || ids.size === chambers.length ? [] : chambers.filter((c) => ids.has(c.id)).map((c) => c.id));
  };

  const toggle = (id: string) => {
    const next = new Set(draft);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    commit(next);
  };

  const label = isAll ? "All chambers" : value.length === 1 ? (chambers.find((c) => c.id === value[0])?.name ?? "1 chamber") : `${value.length} chambers`;

  return (
    <div ref={root} className="relative flex flex-col gap-1">
      <span id="chamber-filter-label" className="text-[11px] font-medium uppercase tracking-wide text-ink-3">
        Chamber
      </span>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby="chamber-filter-label chamber-filter-value"
        onClick={() => (open ? setOpen(false) : openList())}
        className={`flex h-8 w-44 items-center gap-2 rounded border pl-2.5 pr-2 text-left text-[13px] text-ink outline-none transition-colors hover:border-line-strong focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-100 ${
          isAll ? "border-line bg-surface" : "border-brand-500 bg-brand-50"
        }`}
      >
        <span id="chamber-filter-value" className="flex-1 truncate">
          {label}
        </span>
        <ChevronDown size={14} aria-hidden className={`shrink-0 text-ink-3 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Select chambers"
          className="absolute left-0 top-[calc(100%+6px)] z-30 flex w-72 flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-[0_12px_32px_rgb(16_24_40/0.16)]"
        >
          <div className="border-b border-line p-2">
            <div className="relative">
              <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
              <input
                ref={search}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search chambers…"
                aria-label="Search chambers"
                className="h-8 w-full rounded border border-line pl-8 pr-7 text-[13px] outline-none placeholder:text-ink-3 focus-visible:border-brand-500 [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-3 hover:text-ink">
                  <X size={13} />
                </button>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between px-0.5 text-xs">
              <span className="text-ink-3">
                {draft.size === 0 ? "None ticked · showing all" : draft.size === chambers.length ? `All ${chambers.length} selected` : `${draft.size} of ${chambers.length} selected`}
              </span>
              <span className="flex gap-3">
                <button
                  type="button"
                  onClick={() => commit(new Set(chambers.map((c) => c.id)))}
                  disabled={draft.size === chambers.length}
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
            {visible.length === 0 && <p className="px-3 py-4 text-center text-xs text-ink-3">No chambers match “{query}”.</p>}
            {visible.map((c) => (
              <label key={c.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50">
                <input type="checkbox" checked={isChecked(c.id)} onChange={() => toggle(c.id)} className="size-3.5 accent-brand-600" />
                <span className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
                  <span className="text-[13px] font-medium text-ink">{c.name}</span>
                  <span className="truncate text-[11px] text-ink-3">{c.model ?? c.id}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

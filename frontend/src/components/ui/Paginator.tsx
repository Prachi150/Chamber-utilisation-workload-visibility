"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { IconButton } from "./Controls";

interface Props {
  /** Zero-based page index. */
  page: number;
  pageSize: number;
  total: number;
  pageSizes?: readonly number[];
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

/** "Items per page [10]   1 – 10 of 58   ‹ ›", as on IOsense's own tables. */
export function Paginator({ page, pageSize, total, pageSizes = [10, 25, 50, 100], onPageChange, onPageSizeChange }: Props) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : page * pageSize + 1;
  const last = Math.min(total, (page + 1) * pageSize);
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-end gap-x-5 gap-y-2 text-xs text-ink-2">
      <label className="flex items-center gap-2">
        Items per page
        <select
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
          className="h-7 rounded border border-line bg-surface px-1.5 text-xs text-ink outline-none hover:border-line-strong focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-100"
        >
          {pageSizes.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <span className="tabular" aria-live="polite">
        {first} – {last} of {total}
      </span>
      <span className="flex items-center gap-1">
        <IconButton label="Previous page" onClick={() => onPageChange(page - 1)} disabled={page === 0}>
          <ChevronLeft size={16} />
        </IconButton>
        <IconButton label="Next page" onClick={() => onPageChange(page + 1)} disabled={page >= pages - 1}>
          <ChevronRight size={16} />
        </IconButton>
      </span>
    </nav>
  );
}

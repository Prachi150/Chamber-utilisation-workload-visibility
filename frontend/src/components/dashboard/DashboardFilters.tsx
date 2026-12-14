"use client";

import { RotateCcw } from "lucide-react";
import type { Chamber, TestStatus } from "@/types/domain";
import type { DashboardFilterState } from "@/hooks/useDashboardFilters";
import { hasTestFilters, type WorkloadFilters } from "@/lib/utilisation/aggregate";
import { MultiSelect, type MultiOption } from "@/components/ui/MultiSelect";

const STATUS_OPTIONS: MultiOption[] = [
  { value: "planned", label: "Not Started" },
  { value: "running", label: "In Progress" },
  { value: "downtime", label: "Downtime" },
  { value: "cancelled", label: "Cancelled" },
  { value: "completed", label: "Completed" },
];

interface Props {
  filters: DashboardFilterState;
  chambers: Chamber[];
  /** Choices found in the loaded data (the source's own wording). */
  testTypes: string[];
  categories: string[];
  onChange: (patch: Partial<WorkloadFilters>) => void;
  onReset: () => void;
}

export function DashboardFilters({ filters, chambers, testTypes, categories, onChange, onReset }: Props) {
  const dirty =
    filters.range.kind !== "preset" ||
    filters.range.preset !== "currentMonth" ||
    filters.chamberIds.length > 0 ||
    hasTestFilters(filters) ||
    filters.kpi != null;

  return (
    <div role="search" aria-label="Dashboard filters" className="flex flex-wrap items-center gap-1.5">
      <MultiSelect
        id="filter-chamber"
        label="Chamber"
        noun="chambers"
        options={chambers.map((c) => ({ value: c.id, label: c.name, hint: c.model }))}
        value={filters.chamberIds}
        onChange={(chamberIds) => onChange({ chamberIds })}
      />
      <MultiSelect
        id="filter-test-type"
        label="Test type"
        noun="test types"
        options={choices(testTypes, filters.testTypes)}
        value={filters.testTypes}
        onChange={(testTypes) => onChange({ testTypes })}
      />
      <MultiSelect
        id="filter-category"
        label="Product category"
        noun="categories"
        options={choices(categories, filters.productCategories)}
        value={filters.productCategories}
        onChange={(productCategories) => onChange({ productCategories })}
      />
      <MultiSelect
        id="filter-status"
        label="Test status"
        noun="statuses"
        options={STATUS_OPTIONS}
        value={filters.testStatuses}
        onChange={(statuses) => onChange({ testStatuses: statuses as TestStatus[] })}
      />

      {dirty && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-xs font-semibold text-ink-2 outline-none hover:bg-[#f1f5f9] focus-visible:ring-2 focus-visible:ring-brand-500/40"
        >
          <RotateCcw size={14} /> Reset
        </button>
      )}
    </div>
  );
}

/** The values found in the data, plus any selection from the URL the loaded data lacks, so it stays visible. */
const choices = (values: string[], selected: string[]): MultiOption[] =>
  [...values, ...selected.filter((v) => !values.includes(v))].map((v) => ({ value: v, label: v }));

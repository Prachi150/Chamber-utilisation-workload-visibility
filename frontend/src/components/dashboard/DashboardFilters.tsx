"use client";

import { RotateCcw } from "lucide-react";
import type { Chamber, TestStatus } from "@/types/domain";
import type { DashboardFilterState } from "@/hooks/useDashboardFilters";
import type { WorkloadFilters } from "@/lib/utilisation/aggregate";
import type { RangeSelection } from "@/lib/utilisation/periods";
import { FilterSelect, type Option } from "@/components/ui/Controls";
import { DateRangePicker } from "./DateRangePicker";
import { ChamberMultiSelect } from "./ChamberMultiSelect";

const STATUS_OPTIONS: Option<TestStatus | "all">[] = [
  { value: "all", label: "All statuses" },
  { value: "running", label: "Running" },
  { value: "planned", label: "Planned" },
  { value: "completed", label: "Completed" },
];

interface Props {
  filters: DashboardFilterState;
  chambers: Chamber[];
  /** Choices found in the loaded data (the source's own wording). */
  testTypes: string[];
  categories: string[];
  now: number;
  onChange: (patch: Partial<WorkloadFilters>) => void;
  onRangeChange: (range: RangeSelection) => void;
  onReset: () => void;
}

export function DashboardFilters({ filters, chambers, testTypes, categories, now, onChange, onRangeChange, onReset }: Props) {
  const dirty =
    filters.range.kind !== "preset" ||
    filters.range.preset !== "currentWeek" ||
    filters.chamberIds.length > 0 ||
    filters.testType !== "all" ||
    filters.productCategory !== "all" ||
    filters.testStatus !== "all";

  return (
    <div role="search" aria-label="Dashboard filters" className="flex flex-wrap items-end gap-x-4 gap-y-3">
      <DateRangePicker selection={filters.range} now={now} onApply={onRangeChange} />

      <ChamberMultiSelect chambers={chambers} value={filters.chamberIds} onChange={(chamberIds) => onChange({ chamberIds })} />
      <FilterSelect
        id="filter-test-type"
        label="Test type"
        value={filters.testType}
        width="w-40"
        options={[{ value: "all", label: "All test types" }, ...withSelected(testTypes, filters.testType).map((t) => ({ value: t, label: t }))]}
        onChange={(testType) => onChange({ testType })}
      />
      <FilterSelect
        id="filter-category"
        label="Product category"
        value={filters.productCategory}
        width="w-40"
        options={[{ value: "all", label: "All categories" }, ...withSelected(categories, filters.productCategory).map((c) => ({ value: c, label: c }))]}
        onChange={(productCategory) => onChange({ productCategory })}
      />
      <FilterSelect
        id="filter-status"
        label="Test status"
        value={filters.testStatus}
        width="w-36"
        options={STATUS_OPTIONS}
        onChange={(testStatus) => onChange({ testStatus })}
      />

      {dirty && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex h-8 items-center gap-1.5 rounded px-2 text-[13px] font-medium text-brand-600 outline-none hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <RotateCcw size={13} /> Reset
        </button>
      )}
    </div>
  );
}

/** Keeps a selection from the URL visible even when the loaded data has no such value. */
const withSelected = (values: string[], selected: string) => (selected === "all" || values.includes(selected) ? values : [...values, selected]);

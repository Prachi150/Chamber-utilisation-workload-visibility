"use client";

import { RotateCcw } from "lucide-react";
import type { Chamber, ProductCategory, TestStatus, TestType } from "@/types/domain";
import type { DashboardFilterState } from "@/hooks/useDashboardFilters";
import type { WorkloadFilters } from "@/lib/utilisation/aggregate";
import type { RangeSelection } from "@/lib/utilisation/periods";
import { FilterSelect, type Option } from "@/components/ui/Controls";
import { DateRangePicker } from "./DateRangePicker";

const TEST_TYPES: TestType[] = ["High Temperature", "Low Temperature", "Damp Heat", "Humidity Cycling", "Thermal Cycling", "Thermal Shock"];
const CATEGORIES: ProductCategory[] = ["Refrigerator", "Washing Machine", "Air Conditioner", "Monitor / TV", "Microwave Oven", "Water Purifier"];

const STATUS_OPTIONS: Option<TestStatus | "all">[] = [
  { value: "all", label: "All statuses" },
  { value: "running", label: "Running" },
  { value: "planned", label: "Planned" },
  { value: "completed", label: "Completed" },
];

interface Props {
  filters: DashboardFilterState;
  chambers: Chamber[];
  now: number;
  onChange: (patch: Partial<WorkloadFilters>) => void;
  onRangeChange: (range: RangeSelection) => void;
  onReset: () => void;
}

export function DashboardFilters({ filters, chambers, now, onChange, onRangeChange, onReset }: Props) {
  const dirty =
    filters.range.kind !== "preset" ||
    filters.range.preset !== "currentWeek" ||
    filters.chamberId !== "all" ||
    filters.testType !== "all" ||
    filters.productCategory !== "all" ||
    filters.testStatus !== "all";

  return (
    <div role="search" aria-label="Dashboard filters" className="flex flex-wrap items-end gap-x-4 gap-y-3">
      <DateRangePicker selection={filters.range} now={now} onApply={onRangeChange} />

      <FilterSelect
        id="filter-chamber"
        label="Chamber"
        value={filters.chamberId}
        width="w-36"
        options={[{ value: "all", label: "All chambers" }, ...chambers.map((c) => ({ value: c.id, label: c.name }))]}
        onChange={(chamberId) => onChange({ chamberId })}
      />
      <FilterSelect
        id="filter-test-type"
        label="Test type"
        value={filters.testType}
        width="w-40"
        options={[{ value: "all", label: "All test types" }, ...TEST_TYPES.map((t) => ({ value: t, label: t }))]}
        onChange={(testType) => onChange({ testType })}
      />
      <FilterSelect
        id="filter-category"
        label="Product category"
        value={filters.productCategory}
        width="w-40"
        options={[{ value: "all", label: "All categories" }, ...CATEGORIES.map((c) => ({ value: c, label: c }))]}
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

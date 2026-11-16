import { format } from "date-fns";
import type { ChamberRow, WorkloadFilters } from "@/lib/utilisation/aggregate";
import type { MachineTime } from "@/types/domain";
import type { UtilisationDefinition } from "@/lib/utilisation/definition";
import { displaySpan, HOUR_MS } from "@/lib/utilisation/intervals";
import type { Period } from "@/lib/utilisation/periods";

const STATUS_LABEL = { planned: "Not Started", running: "In Progress", downtime: "Downtime", cancelled: "Cancelled", completed: "Completed" } as const;
const DATE_FMT = "dd mmm yyyy hh:mm";

const head = (value: string) => ({ value, fontWeight: "bold" as const, backgroundColor: "#E8EEF9" });
const date = (ms: number | undefined) => (ms == null ? null : { value: new Date(ms), type: Date, format: DATE_FMT });
const num = (value: number, fmt = "0.0") => ({ value: Math.round(value * 10) / 10, type: Number, format: fmt });

/**
 * Builds and downloads an .xlsx of the current view: every test plan in the
 * selected range (respecting filters) plus a per-chamber capacity summary.
 * The writer is loaded on demand so it never weighs on the first page load.
 */
export async function exportWorkloadWorkbook(opts: {
  rows: ChamberRow[];
  period: Period;
  filters: WorkloadFilters;
  definition: UtilisationDefinition;
  now: number;
  /** Runtime/downtime each chamber reported for the range (IOsense). */
  machineTime?: MachineTime;
}) {
  const { rows, period, filters, definition, now, machineTime } = opts;
  const { default: writeXlsxFile } = await import("write-excel-file/browser");

  const tests = rows
    .flatMap(({ chamber, stats }) => stats.tests.map((t) => ({ chamber, t, span: displaySpan(t) })))
    .sort((a, b) => a.chamber.name.localeCompare(b.chamber.name) || a.span.start - b.span.start);

  const planSheet = [
    [
      "Chamber",
      "Test ID",
      "Test name",
      "Test type",
      "Product category",
      "Part name",
      "Part number",
      "Supplier",
      "Quantity tested",
      "Quantity rejected",
      "Status",
      "Planned start",
      "Planned end",
      "Actual start",
      "Actual / expected end",
      "Duration (h)",
      "Inspector",
      "Reliability plan",
    ].map(head),
    ...tests.map(({ chamber, t, span }) => [
      chamber.name,
      t.id,
      t.testName,
      t.testType,
      t.productCategory,
      t.partName,
      t.partNumber,
      t.supplier,
      { value: t.quantity, type: Number },
      t.quantityDestroyed == null ? "" : { value: t.quantityDestroyed, type: Number },
      STATUS_LABEL[t.status],
      date(t.plannedStart),
      date(t.plannedEnd),
      date(t.actualStart),
      date(span.end),
      num((span.end - span.start) / HOUR_MS),
      t.inspector ?? "",
      t.planId ?? "",
    ]),
  ];

  const activeFilters = [
    filters.chamberIds.length ? rows.map((r) => r.chamber.name).join(", ") : null,
    filters.testType !== "all" ? filters.testType : null,
    filters.productCategory !== "all" ? filters.productCategory : null,
    filters.testStatus !== "all" ? STATUS_LABEL[filters.testStatus] : null,
  ].filter(Boolean);

  const summarySheet = [
    [head("Range"), period.label],
    [head("Generated"), format(now, "dd MMM yyyy, HH:mm")],
    [head("Filters"), activeFilters.length ? activeFilters.join(" · ") : "None"],
    [head("Utilisation"), definition.formula],
    ...(machineTime ? [[head("Runtime / downtime"), "As reported by each chamber in IOsense for this date range"]] : []),
    [],
    ["Chamber", "Device ID", "Tests", "Utilisation %", "Occupied (h)", "Available (h)", "Runtime (h)", "Downtime (h)", "Capacity (h)"].map(head),
    ...rows.map(({ chamber, stats }) => {
      // IOsense reports run/stop totals per chamber; the demo plant has its own downtime events.
      const run = machineTime?.byChamber[chamber.id];
      return [
        chamber.name,
        chamber.id,
        { value: stats.tests.length, type: Number },
        stats.utilisation == null ? "N/A" : num(stats.utilisation),
        stats.hasData ? num(stats.occupiedHours) : "N/A",
        stats.hasData ? num(stats.idleHours) : "N/A",
        run ? num(run.runHours) : "N/A",
        machineTime ? (run ? num(run.downHours) : "N/A") : stats.hasData ? num(stats.downtimeHours) : "N/A",
        stats.hasData ? num(stats.capacityHours) : "N/A",
      ];
    }),
  ];

  const fileName = `chamber-test-plans_${format(period.start, "yyyyMMdd")}-${format(period.end - 1, "yyyyMMdd")}.xlsx`;
  await writeXlsxFile(
    [
      {
        sheet: "Test plans",
        data: planSheet,
        stickyRowsCount: 1,
        columns: [12, 14, 40, 18, 18, 24, 16, 22, 9, 9, 12, 18, 18, 18, 20, 12, 26, 30].map((width) => ({ width })),
      },
      {
        sheet: "Chamber summary",
        data: summarySheet,
        columns: [16, 16, 8, 14, 14, 14, 13, 14, 14].map((width) => ({ width })),
      },
    ],
    { fontFamily: "Calibri", fontSize: 11 },
  ).toFile(fileName);
  return { fileName, testCount: tests.length };
}
